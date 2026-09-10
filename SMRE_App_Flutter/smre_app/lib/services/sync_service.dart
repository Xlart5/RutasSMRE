import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';

import '../data/local/escaneo_queue.dart';
import '../data/local/maleta_cache.dart';
import '../data/local/offline_queue.dart';
import '../data/models/evento_qr_model.dart';
import '../data/models/punto_gps_model.dart';
import '../data/models/ruta_model.dart';
import '../data/repositories/ruta_repository.dart';
import 'connectivity_service.dart';

/// Sincroniza las colas locales (GPS + escaneos QR) con Firestore
/// apenas se recupera la conexión. Garantiza RNF02: ningún dato offline se pierde.
///
/// Al sincronizar un escaneo también:
/// - Actualiza la máquina de estados de la maleta en `maletas_electorales`.
/// - Valida la asignación del chofer (RF08): si la maleta no le corresponde,
///   marca `coincideAsignacion=false` y crea la alerta correspondiente.
/// - Marca el recinto como completado en la ruta al entregar (RF06/RF11).
class SyncService {
  final OfflineQueue _queue;
  final EscaneoQueue _escaneoQueue;
  final RutaRepository _rutaRepository;
  final MaletaCache _maletaCache;
  final FirebaseFirestore _firestore;
  final ConnectivityService _connectivity;
  StreamSubscription<bool>? _sub;
  Timer? _reintentoTimer;
  bool _sincronizando = false;
  String? _resetGen;

  SyncService({
    required OfflineQueue queue,
    EscaneoQueue? escaneoQueue,
    required RutaRepository rutaRepository,
    MaletaCache? maletaCache,
    FirebaseFirestore? firestore,
    required ConnectivityService connectivity,
  })  : _queue = queue,
        _escaneoQueue = escaneoQueue ?? EscaneoQueue(),
        _rutaRepository = rutaRepository,
        _maletaCache = maletaCache ?? MaletaCache(),
        _firestore = firestore ?? FirebaseFirestore.instance,
        _connectivity = connectivity;

  void iniciar() {
    _sub = _connectivity.cambios.listen((enLinea) {
      if (enLinea) sincronizarPendientes();
    });
    if (_connectivity.enLinea) sincronizarPendientes();
    _verificarResetMaletas();
  }

  /// Verifica (con caché por lote) si una ruta sigue existiendo.
  Future<bool> _existeRuta(String rutaId) async {
    try {
      final doc = await _firestore.collection('rutas').doc(rutaId).get();
      return doc.exists;
    } catch (_) {
      return true; // si no se puede verificar, no se descarta
    }
  }

  /// Si el administrador reinició las maletas (nueva generación), limpia la
  /// caché local de este dispositivo para que las validaciones arranquen de cero.
  Future<void> _verificarResetMaletas() async {
    try {
      final doc = await _firestore.collection('config').doc('sistema').get();
      final gen = doc.data()?['maletasResetEn'] as String?;
      if (gen != null && gen != _maletaCache.gen) {
        await _maletaCache.limpiar();
        await _maletaCache.guardarGen(gen);
        _resetGen = gen;
      }
    } catch (_) {}
  }

  void detener() {
    _sub?.cancel();
    _reintentoTimer?.cancel();
  }

  /// Solicita una sincronización inmediata si hay conexión.
  /// Se invoca tras cada escaneo QR y al volver la app a primer plano,
  /// para que los datos suban AL INSTANTE sin esperar un cambio de red.
  void solicitarSincronizacion() {
    if (!_connectivity.enLinea) return;
    sincronizarPendientes();
  }

  Future<int> sincronizarPendientes() async {
    if (_sincronizando) return 0;
    _sincronizando = true;
    var subidos = 0;
    try {
      // 1. Puntos GPS en LOTES por ruta (una sola ida y vuelta de red
      //    por cada 400 puntos). Se descartan los de rutas eliminadas por
      //    el admin (escribir en su subcolección recrearía el fantasma).
      const maxPorLote = 400;
      final pendientes = _queue.pendientes;
      final rutasValidas = <String, bool>{};
      final porRuta = <String, List<PuntoGpsModel>>{};
      for (final punto in pendientes) {
        final existe = rutasValidas[punto.rutaId] ??= await _existeRuta(punto.rutaId);
        if (!existe) {
          await _queue.marcarSincronizado(punto.id);
          continue;
        }
        (porRuta[punto.rutaId] ??= []).add(punto);
      }
      var falloGps = false;
      for (final entry in porRuta.entries) {
        if (falloGps) break;
        for (var i = 0; i < entry.value.length; i += maxPorLote) {
          final fin = (i + maxPorLote < entry.value.length) ? i + maxPorLote : entry.value.length;
          final lote = entry.value.sublist(i, fin);
          try {
            await _rutaRepository.registrarPuntosGpsLote(
              entry.key,
              [for (final p in lote) p.toMap()],
            );
            for (final p in lote) {
              await _queue.marcarSincronizado(p.id);
            }
            subidos += lote.length;
          } catch (_) {
            falloGps = true;
            break;
          }
        }
      }
      await _queue.limpiarAntiguos();

      // 2. Eventos QR (escaneos) - offline-first
      final escaneosPendientes = _escaneoQueue.pendientes;
      for (final evento in escaneosPendientes) {
        // Eventos anteriores a un reinicio de maletas: se descartan
        // (la maleta ya no existe, no deben recrearse en Firestore).
        if (_resetGen != null && evento.timestamp.isBefore(DateTime.parse(_resetGen!))) {
          await _escaneoQueue.marcarSincronizado(evento.id);
          continue;
        }
        try {
          await _firestore.collection('eventos_qr').doc(evento.id).set(evento.toMap());
          await _actualizarEstadoMaleta(evento);
          await _marcarRecintoCompletadoSiCorresponde(evento);
          await _escaneoQueue.marcarSincronizado(evento.id);
          subidos++;
        } catch (_) {
          break;
        }
      }
      await _escaneoQueue.limpiarAntiguos();
    } finally {
      _sincronizando = false;
    }
    _programarReintento();
    return subidos;
  }

  /// Si quedan pendientes con conexión activa, reintenta en 10 segundos.
  /// Cubre el caso de que la señal "regrese" pero la red aún no esté lista,
  /// o que la primera subida falle: el sistema persiste hasta vaciar la cola.
  void _programarReintento() {
    _reintentoTimer?.cancel();
    _reintentoTimer = null;
    if (!_connectivity.enLinea) return;
    if (pendientesCount > 0) {
      _reintentoTimer = Timer(const Duration(seconds: 10), () {
        if (_connectivity.enLinea && pendientesCount > 0) {
          sincronizarPendientes();
        }
      });
    }
  }

  Future<void> _actualizarEstadoMaleta(EventoQRModel evento) async {
    try {
      final codigo = evento.codigoQr;
      final tipo = evento.tipoEvento;
      final data = <String, dynamic>{};

      switch (tipo) {
        case TipoEventoQR.registroCDL:
          data['estado'] = 'armada';
          break;
        case TipoEventoQR.asignacionBus:
          data['estado'] = 'enTransito';
          data['choferAsignadoId'] = evento.operadorId;
          data['busId'] = evento.busId;
          break;
        case TipoEventoQR.entregaRecinto:
          data['estado'] = 'entregada';
          data['horaEntrega'] = evento.timestamp.toIso8601String();
          data['recintoEntregaId'] = evento.recintoId;
          break;
        case TipoEventoQR.recogidaBus:
          data['estado'] = 'recolectada';
          data['horaRecojo'] = evento.timestamp.toIso8601String();
          break;
        case TipoEventoQR.retornoCDL:
          data['estado'] = 'retornada';
          data['horaRetornoCDL'] = evento.timestamp.toIso8601String();
          break;
      }

      // RF08: en entrega/recogida se valida que la maleta esté asignada a
      // este chofer. Si no coincide, dispara la alerta de discrepancia.
      if (tipo == TipoEventoQR.entregaRecinto || tipo == TipoEventoQR.recogidaBus) {
        final coincide = await _validarAsignacion(evento);
        data['coincideAsignacion'] = coincide;
      }

      await _firestore.collection('maletas_electorales').doc(codigo).set(data, SetOptions(merge: true));

      // Mantener la caché local consistente con Firestore.
      final cache = _maletaCache.obtener(codigo) ?? <String, dynamic>{};
      cache.addAll(Map<String, dynamic>.from(data)..removeWhere((k, v) => v == null));
      await _maletaCache.guardar(codigo, cache);
    } catch (_) {
      // No bloquea la sincronización del resto de eventos.
    }
  }

  /// Compara `choferAsignadoId` de la maleta con el operador del escaneo.
  /// Devuelve true si coincide; si no, crea la alerta RF08 y devuelve false.
  Future<bool> _validarAsignacion(EventoQRModel evento) async {
    try {
      final doc = await _firestore.collection('maletas_electorales').doc(evento.codigoQr).get();
      final asignado = doc.data()?['choferAsignadoId'] as String?;
      if (asignado == null || asignado == evento.operadorId) return true;

      await _firestore.collection('alertas').add({
        'tipo': 'maletaNoAsignada',
        'rutaId': evento.rutaId,
        'choferId': evento.operadorId,
        'choferNombre': evento.operadorNombre,
        'codigoQr': evento.codigoQr,
        'recintoId': evento.recintoId,
        'busId': evento.busId,
        'detalle': 'El chofer ${evento.operadorNombre} escaneó la maleta '
            '${evento.codigoQr} que no está asignada a su bus.',
        'timestamp': evento.timestamp.toIso8601String(),
        'resuelto': false,
      });
      return false;
    } catch (_) {
      return true; // si no se puede leer, no bloquea por defecto
    }
  }

  /// Al entregar una maleta en un recinto, marca la parada como completada
  /// en la ruta para que el panel y la app reflejen el avance.
  Future<void> _marcarRecintoCompletadoSiCorresponde(EventoQRModel evento) async {
    if (evento.tipoEvento != TipoEventoQR.entregaRecinto) return;
    final rutaId = evento.rutaId;
    final recintoId = evento.recintoId;
    if (rutaId == null || recintoId == null) return;

    try {
      final snap = await _firestore.collection('rutas').doc(rutaId).get();
      final ruta = RutaModel.fromMap(rutaId, snap.data() ?? {});
      final actualizada = ruta.recintos
          .map((r) => r.recintoId == recintoId
              ? RecintoParada(
                  recintoId: r.recintoId,
                  nombre: r.nombre,
                  lat: r.lat,
                  lng: r.lng,
                  completado: true,
                  horaLlegada: r.horaLlegada ?? evento.timestamp,
                )
              : r)
          .toList();
      await _rutaRepository.marcarRecintoCompletado(rutaId, recintoId, actualizada);
    } catch (_) {
      // No bloquea: el evento QR ya quedó registrado en Firestore.
    }
  }

  int get pendientesCount => _queue.cantidadPendiente + _escaneoQueue.cantidadPendiente;
  int get pendientesGps => _queue.cantidadPendiente;
  int get pendientesEscaneos => _escaneoQueue.cantidadPendiente;
}
