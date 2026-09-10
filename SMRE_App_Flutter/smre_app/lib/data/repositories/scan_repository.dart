import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:uuid/uuid.dart';

import '../local/escaneo_queue.dart';
import '../local/maleta_cache.dart';
import '../models/evento_qr_model.dart';
import '../../services/connectivity_service.dart';
import 'auth_repository.dart';

/// Resultado de un escaneo QR con validación local.
class ResultadoEscaneoQR {
  final bool exitoso;
  final bool esDuplicado;
  final bool procesadoOffline;
  final String mensaje;
  final EventoQRModel? evento;

  ResultadoEscaneoQR({
    required this.exitoso,
    required this.esDuplicado,
    required this.procesadoOffline,
    required this.mensaje,
    this.evento,
  });
}

/// Repository que gestiona el flujo completo de escaneos QR de manera
/// offline-first, validando la máquina de estados de la maleta electoral:
///
///   registroCDL (salida CDL)  -> armada
///   asignacionBus             -> enTransito (requiere estado armada)
///   entregaRecinto            -> entregada  (requiere enTransito + asignada a este chofer)
///   recogidaBus               -> recolectada (requiere entregada en ESTE recinto)
///   retornoCDL (ingreso CDL)  -> retornada  (requiere recolectada)
///
/// La validación usa la caché local (MaletaCache), por lo que funciona
/// sin conexión para las maletas ya conocidas por este dispositivo.
class ScanRepository {
  final EscaneoQueue _queue;
  final MaletaCache _maletaCache;
  final ConnectivityService _connectivity;
  final FirebaseFirestore _firestore;
  final _uuid = const Uuid();

  /// Callback que se ejecuta tras registrar un evento en la cola local.
  /// Se usa para disparar la sincronización inmediata si hay conexión
  /// (configurado en core_providers con el SyncService).
  void Function()? alRegistrarEvento;

  ScanRepository({
    FirebaseFirestore? firestore,
    EscaneoQueue? queue,
    AuthRepository? authRepository,
    MaletaCache? maletaCache,
    required ConnectivityService connectivity,
  })  : _queue = queue ?? EscaneoQueue(),
        _maletaCache = maletaCache ?? MaletaCache(),
        _firestore = firestore ?? FirebaseFirestore.instance,
        _connectivity = connectivity;

  /// Precarga en la caché local las maletas asignadas a este chofer,
  /// para poder validar entregas/recogidas incluso sin conexión.
  Future<void> precargarMaletasChofer(String choferId) async {
    if (!_connectivity.enLinea) return;
    try {
      final snap = await _firestore
          .collection('maletas_electorales')
          .where('choferAsignadoId', isEqualTo: choferId)
          .get();
      for (final doc in snap.docs) {
        final d = doc.data();
        await _maletaCache.guardar(doc.id, {
          'estado': d['estado'],
          'choferAsignadoId': d['choferAsignadoId'],
          'recintoEntregaId': d['recintoEntregaId'],
          'busId': d['busId'],
        });
      }
    } catch (_) {
      // Sin datos precargados: la validación pedirá conexión.
    }
  }

  /// Registra un evento QR validando la máquina de estados.
  /// Siempre se guarda primero en la cola local (offline-first).
  Future<ResultadoEscaneoQR> registrarEscaneo({
    required String codigoQr,
    required TipoEventoQR tipoEvento,
    required String operadorId,
    required String operadorNombre,
    String? rutaId,
    String? busId,
    String? recintoId,
    double? lat,
    double? lng,
    String? notas,
    bool verificarDuplicado = true,
  }) async {
    if (verificarDuplicado &&
        _queue.existeEscaneoReciente(codigoQr, tipoEvento: tipoEvento)) {
      return ResultadoEscaneoQR(
        exitoso: false,
        esDuplicado: true,
        procesadoOffline: false,
        mensaje: 'Este código ya fue escaneado para esta misma operación hace instantes. '
            'Posible re-lectura de la cámara. Si desea pasar la maleta a la siguiente etapa, '
            'cambie el modo de escaneo.',
      );
    }

    // 1. Resolver el estado actual de la maleta (caché local o Firestore).
    var estado = _maletaCache.obtener(codigoQr);
    if (estado == null && _connectivity.enLinea) {
      estado = await _estadoRemoto(codigoQr);
    }

    // 2. Validar la transición de estados.
    final validacion = _validarTransicion(
      estadoActual: estado,
      tipoEvento: tipoEvento,
      operadorId: operadorId,
      recintoId: recintoId,
      busId: busId,
    );
    if (!validacion.valido) {
      // RF08: si intenta entregar/recoger una maleta de otro chofer,
      // genera la alerta para los monitorizadores (si hay conexión).
      if (validacion.alertaNoAsignada && _connectivity.enLinea) {
        try {
          await _firestore.collection('alertas').add({
            'tipo': 'maletaNoAsignada',
            'rutaId': rutaId,
            'choferId': operadorId,
            'choferNombre': operadorNombre,
            'codigoQr': codigoQr,
            'recintoId': recintoId,
            'busId': busId,
            'detalle': 'El chofer $operadorNombre intentó escanear la maleta '
                '$codigoQr que está asignada a otro bus.',
            'timestamp': DateTime.now().toIso8601String(),
            'resuelto': false,
          });
        } catch (_) {}
      }
      return ResultadoEscaneoQR(
        exitoso: false,
        esDuplicado: false,
        procesadoOffline: false,
        mensaje: validacion.mensaje,
      );
    }

    // 3. Registrar el evento en la cola local (offline-first).
    final evento = EventoQRModel(
      id: _uuid.v4(),
      codigoQr: codigoQr,
      tipoEvento: tipoEvento,
      operadorId: operadorId,
      operadorNombre: operadorNombre,
      rutaId: rutaId,
      busId: busId,
      recintoId: recintoId,
      lat: lat,
      lng: lng,
      notas: notas,
      sincronizado: false,
    );
    await _queue.agregar(evento);

    // 4. Actualización optimista de la caché local para los
    //    siguientes escaneos (incluso sin conexión).
    await _maletaCache.guardar(codigoQr, validacion.estadoNuevo!);

    // 5. Sincronización inmediata si hay conexión (instantánea).
    alRegistrarEvento?.call();

    return ResultadoEscaneoQR(
      exitoso: true,
      esDuplicado: false,
      procesadoOffline: true,
      mensaje: validacion.mensaje,
      evento: evento,
    );
  }

  Future<Map<String, dynamic>?> _estadoRemoto(String codigoQr) async {
    try {
      final doc = await _firestore.collection('maletas_electorales').doc(codigoQr).get();
      if (!doc.exists) return null;
      final d = doc.data()!;
      final estado = {
        'estado': d['estado'],
        'choferAsignadoId': d['choferAsignadoId'],
        'recintoEntregaId': d['recintoEntregaId'],
        'busId': d['busId'],
      };
      await _maletaCache.guardar(codigoQr, estado);
      return estado;
    } catch (_) {
      return null;
    }
  }

  _Validacion _validarTransicion({
    required Map<String, dynamic>? estadoActual,
    required TipoEventoQR tipoEvento,
    required String operadorId,
    required String? recintoId,
    required String? busId,
  }) {
    final estadoActualStr = estadoActual?['estado'] as String?;

    switch (tipoEvento) {
      case TipoEventoQR.registroCDL:
        // Salida del CDL: maleta nueva o reutilizada de un proceso anterior.
        if (estadoActualStr != null && estadoActualStr != 'retornada') {
          return _Validacion.error(
              'Esta maleta ya fue registrada en el CDL (estado actual: ${_etiquetaEstado(estadoActualStr)}).');
        }
        return _Validacion.ok('armada', {
          'estado': 'armada',
          'choferAsignadoId': null,
          'recintoEntregaId': null,
          'busId': null,
        }, 'Maleta registrada (salida CDL). Estado: ARMADA.');

      case TipoEventoQR.asignacionBus:
        if (estadoActualStr == null) {
          return _Validacion.error(
              'Esta maleta no está registrada en el sistema. Primero regístrela en el CDL (salida).');
        }
        if (estadoActualStr != 'armada') {
          return _Validacion.error(
              'No se puede asignar al bus: la maleta está en estado ${_etiquetaEstado(estadoActualStr)}. '
              'Solo se asignan maletas ARMADAS en el CDL.');
        }
        return _Validacion.ok('enTransito', {
          'estado': 'enTransito',
          'choferAsignadoId': operadorId,
          'recintoEntregaId': null,
          'busId': busId,
        }, 'Maleta cargada al bus. Estado: EN TRÁNSITO.');

      case TipoEventoQR.entregaRecinto:
        if (estadoActualStr == null) {
          return _Validacion.error(
              'No se pudo verificar esta maleta (sin conexión y sin datos locales). '
              'Conecte a internet e intente nuevamente.');
        }
        if (estadoActualStr != 'enTransito') {
          if (estadoActualStr == 'entregada') {
            return _Validacion.error('Esta maleta ya fue entregada en un recinto.');
          }
          return _Validacion.error(
              'No se puede entregar: la maleta no está EN TRÁNSITO en un bus '
              '(estado: ${_etiquetaEstado(estadoActualStr)}).');
        }
        final asignado = estadoActual?['choferAsignadoId'] as String?;
        if (asignado != null && asignado != operadorId) {
          return _Validacion.error(
              'MALETA NO ASIGNADA: esta maleta pertenece a otro bus/chofer. '
              'Se generó una alerta para los monitorizadores.',
              alertaNoAsignada: true);
        }
        return _Validacion.ok('entregada', {
          'estado': 'entregada',
          'choferAsignadoId': asignado,
          'recintoEntregaId': recintoId,
          'busId': estadoActual?['busId'],
        }, 'Maleta BAJADA en el recinto electoral. Estado: ENTREGADA.');

      case TipoEventoQR.recogidaBus:
        if (estadoActualStr == null) {
          return _Validacion.error(
              'No se pudo verificar esta maleta (sin conexión y sin datos locales). '
              'Conecte a internet e intente nuevamente.');
        }
        if (estadoActualStr != 'entregada') {
          return _Validacion.error(
              'No se puede recoger: la maleta no fue ENTREGADA en un recinto '
              '(estado: ${_etiquetaEstado(estadoActualStr)}).');
        }
        final recintoEntrega = estadoActual?['recintoEntregaId'] as String?;
        if (recintoEntrega != null && recintoId != null && recintoEntrega != recintoId) {
          return _Validacion.error('Esta maleta fue entregada en OTRO recinto, no en este.');
        }
        return _Validacion.ok('recolectada', {
          'estado': 'recolectada',
          'choferAsignadoId': estadoActual?['choferAsignadoId'],
          'recintoEntregaId': recintoEntrega,
          'busId': estadoActual?['busId'],
        }, 'Maleta SUBIDA nuevamente al bus. Estado: RECOLECTADA.');

      case TipoEventoQR.retornoCDL:
        if (estadoActualStr == null) {
          return _Validacion.error(
              'No se pudo verificar esta maleta (sin conexión y sin datos locales). '
              'Conecte a internet e intente nuevamente.');
        }
        if (estadoActualStr != 'recolectada') {
          return _Validacion.error(
              'No se puede ingresar al CDL: la maleta aún no fue recogida del recinto '
              '(estado: ${_etiquetaEstado(estadoActualStr)}).');
        }
        return _Validacion.ok('retornada', {
          'estado': 'retornada',
          'choferAsignadoId': null,
          'recintoEntregaId': null,
          'busId': null,
        }, 'Maleta INGRESADA al CDL. Estado: RETORNADA. Ciclo completado.');
    }
  }

  String _etiquetaEstado(String estado) {
    switch (estado) {
      case 'armada':
        return 'ARMADA (en CDL)';
      case 'enTransito':
        return 'EN TRÁNSITO (en bus)';
      case 'entregada':
        return 'ENTREGADA (en recinto)';
      case 'enUso':
        return 'EN USO (jornada electoral)';
      case 'recolectada':
        return 'RECOLECTADA (en bus de vuelta)';
      case 'retornada':
        return 'RETORNADA (en CDL)';
      default:
        return estado;
    }
  }

  // --- Consultas auxiliares ---

  Future<ResultadoEscaneoQR> registrarEnCDL({
    required String codigoQr,
    required String operadorId,
    required String operadorNombre,
    String? recintoDestinoId,
    String? recintoDestinoNombre,
    double? lat,
    double? lng,
  }) async {
    return registrarEscaneo(
      codigoQr: codigoQr,
      tipoEvento: TipoEventoQR.registroCDL,
      operadorId: operadorId,
      operadorNombre: operadorNombre,
      recintoId: recintoDestinoId,
      lat: lat,
      lng: lng,
      notas: recintoDestinoNombre != null ? 'Registrada para: $recintoDestinoNombre' : null,
    );
  }

  Future<ResultadoEscaneoQR> asignarAlBus({
    required String codigoQr,
    required String operadorId,
    required String operadorNombre,
    required String busId,
    String? rutaId,
    double? lat,
    double? lng,
  }) async {
    return registrarEscaneo(
      codigoQr: codigoQr,
      tipoEvento: TipoEventoQR.asignacionBus,
      operadorId: operadorId,
      operadorNombre: operadorNombre,
      busId: busId,
      rutaId: rutaId,
      lat: lat,
      lng: lng,
    );
  }

  Future<ResultadoEscaneoQR> entregarEnRecinto({
    required String codigoQr,
    required String operadorId,
    required String operadorNombre,
    required String recintoId,
    String? rutaId,
    double? lat,
    double? lng,
  }) async {
    return registrarEscaneo(
      codigoQr: codigoQr,
      tipoEvento: TipoEventoQR.entregaRecinto,
      operadorId: operadorId,
      operadorNombre: operadorNombre,
      recintoId: recintoId,
      rutaId: rutaId,
      lat: lat,
      lng: lng,
    );
  }

  Future<ResultadoEscaneoQR> recogerDelRecinto({
    required String codigoQr,
    required String operadorId,
    required String operadorNombre,
    required String recintoId,
    String? rutaId,
    double? lat,
    double? lng,
  }) async {
    return registrarEscaneo(
      codigoQr: codigoQr,
      tipoEvento: TipoEventoQR.recogidaBus,
      operadorId: operadorId,
      operadorNombre: operadorNombre,
      recintoId: recintoId,
      rutaId: rutaId,
      lat: lat,
      lng: lng,
    );
  }

  Future<ResultadoEscaneoQR> retornarACDL({
    required String codigoQr,
    required String operadorId,
    required String operadorNombre,
    String? rutaId,
    double? lat,
    double? lng,
  }) async {
    return registrarEscaneo(
      codigoQr: codigoQr,
      tipoEvento: TipoEventoQR.retornoCDL,
      operadorId: operadorId,
      operadorNombre: operadorNombre,
      rutaId: rutaId,
      lat: lat,
      lng: lng,
    );
  }

  List<EventoQRModel> getEventosPendientes() => _queue.pendientes;

  List<EventoQRModel> getEventosPorRuta(String rutaId) =>
      _queue.todos.where((e) => e.rutaId == rutaId).toList();

  List<EventoQRModel> getEventosPorCodigo(String codigoQr) => _queue.getPorCodigo(codigoQr);

  bool esDuplicado(String codigoQr, {TipoEventoQR? tipoEvento}) =>
      _queue.existeEscaneoReciente(codigoQr, tipoEvento: tipoEvento);
}

class _Validacion {
  final bool valido;
  final String mensaje;
  final Map<String, dynamic>? estadoNuevo;
  final bool alertaNoAsignada;

  const _Validacion._(this.valido, this.mensaje, {this.estadoNuevo, this.alertaNoAsignada = false});

  factory _Validacion.ok(String estado, Map<String, dynamic> estadoNuevo, String mensaje) =>
      _Validacion._(true, mensaje, estadoNuevo: estadoNuevo);

  factory _Validacion.error(String mensaje, {bool alertaNoAsignada = false}) =>
      _Validacion._(false, mensaje, alertaNoAsignada: alertaNoAsignada);
}
