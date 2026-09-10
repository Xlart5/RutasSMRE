import 'dart:async';
import 'package:geolocator/geolocator.dart';
import 'package:uuid/uuid.dart';

import '../data/local/offline_queue.dart';
import '../data/models/punto_gps_model.dart';
import '../data/repositories/ruta_repository.dart';
import 'connectivity_service.dart';

/// Umbral (en segundos) a partir del cual una posición prácticamente
/// inmóvil se marca como "parada" y se notifica al panel de monitoreo,
/// tal como se definió en el planteamiento del problema (RF04).
const int kUmbralParadaSegundos = 5;

/// Umbral de velocidad (m/s) por debajo del cual se considera que el
/// vehículo está detenido. ~0.8 m/s ≈ 3 km/h, para tolerar el ruido
/// normal del GPS cuando el vehículo está parado.
const double kVelocidadDetenidoMs = 0.8;

/// Intervalo de captura GPS en el dispositivo (offline-first).
/// Cada 500 ms se registra 1 punto en Hive, haya o no conexión,
/// para conservar el recorrido EXACTO del chofer.
const Duration kIntervaloCapturaGps = Duration(milliseconds: 500);

/// Intervalo de subida a Firestore: cada 1 s se envían en UN SOLO LOTE
/// todos los puntos pendientes, para seguir al chofer casi en tiempo real.
///
/// ATENCIÓN COSTO/BATERÍA: esto genera ~2 escrituras de puntos + 1 del
/// marcador por segundo y por chofer (≈10.800 escrituras/hora/chofer).
/// Si el volumen supera la cuota de Firestore, subir estos valores
/// (p. ej. captura 1 s / subida 5 s) sin cambiar nada más.
const Duration kIntervaloSubidaGps = Duration(seconds: 1);

/// Máximo de puntos por lote de subida (el límite de Firestore es 500
/// operaciones por batch; se deja margen).
const int kMaxPuntosPorLote = 400;

/// Cada cuántos segundos se revalida que la ruta siga existiendo en
/// Firestore (evita recrear documentos fantasma si el admin la eliminó).
const Duration kRevalidarRutaCada = Duration(seconds: 60);

class LocationService {
  final OfflineQueue _queue;
  final RutaRepository _rutaRepository;
  final ConnectivityService _connectivity;
  final _uuid = const Uuid();

  Timer? _timerCaptura;
  Timer? _timerSubida;
  StreamSubscription<dynamic>? _rutaDocSub;
  String? _rutaActivaId;
  bool _capturando = false;
  bool _subiendo = false;
  bool? _rutaExisteCache;
  DateTime? _rutaExisteCuando;

  DateTime? _inicioParada;
  Position? _posicionParadaInicial;

  LocationService({
    required OfflineQueue queue,
    required RutaRepository rutaRepository,
    required ConnectivityService connectivity,
  })  : _queue = queue,
        _rutaRepository = rutaRepository,
        _connectivity = connectivity;

  Future<bool> solicitarPermisos() async {
    var permiso = await Geolocator.checkPermission();
    if (permiso == LocationPermission.denied) {
      permiso = await Geolocator.requestPermission();
    }
    if (permiso == LocationPermission.deniedForever) return false;

    final servicioActivo = await Geolocator.isLocationServiceEnabled();
    if (!servicioActivo) return false;

    // En Android, para operar en segundo plano de forma prolongada se
    // requiere además el permiso "Permitir todo el tiempo"
    // (LocationPermission.always). Se solicita explícitamente aquí.
    if (permiso == LocationPermission.whileInUse) {
      permiso = await Geolocator.requestPermission();
    }
    return permiso == LocationPermission.always || permiso == LocationPermission.whileInUse;
  }

  /// Inicia el seguimiento de alta frecuencia:
  /// - Captura: 1 punto GPS cada 0.5 s, SIEMPRE guardado en Hive primero
  ///   (offline-first: ningún punto se pierde sin señal).
  /// - Subida: cada 1 s se envía en lote lo pendiente a Firestore.
  Future<void> iniciarSeguimiento(String rutaId) async {
    await detenerSeguimiento(); // por si había un seguimiento previo.
    _rutaActivaId = rutaId;
    _rutaExisteCache = null;
    _rutaExisteCuando = null;
    _timerCaptura =
        Timer.periodic(kIntervaloCapturaGps, (_) => _capturarPunto());
    _timerSubida =
        Timer.periodic(kIntervaloSubidaGps, (_) => _subirPendientes());

    // Si el administrador elimina la ruta mientras el chofer la recorre,
    // el seguimiento se detiene solo (evita recrear documentos fantasma).
    _rutaDocSub?.cancel();
    _rutaDocSub = _rutaRepository.escucharRuta(rutaId).listen((snap) {
      if (!snap.exists && _rutaActivaId == rutaId) {
        detenerSeguimiento();
      }
    });
  }

  Future<void> detenerSeguimiento() async {
    _timerCaptura?.cancel();
    _timerCaptura = null;
    _timerSubida?.cancel();
    _timerSubida = null;
    await _rutaDocSub?.cancel();
    _rutaDocSub = null;
    _rutaActivaId = null;
    _rutaExisteCache = null;
    _inicioParada = null;
    // NOTA: no se hace "flush" final aquí a propósito: si la ruta fue
    // eliminada por el admin, subir recrearía el documento fantasma.
    // Los puntos pendientes los sube SyncService (que sí valida la ruta).
  }

  /// Obtiene la última posición conocida del dispositivo.
  Future<Position?> obtenerUltimaPosicion() async {
    try {
      return await Geolocator.getLastKnownPosition();
    } catch (_) {
      return null;
    }
  }

  /// Un tick de captura: pide el fix GPS actual y lo guarda en la cola
  /// local. Si el fix tarda, el guard _capturando salta ticks para no
  /// encimar peticiones.
  Future<void> _capturarPunto() async {
    final rutaId = _rutaActivaId;
    if (rutaId == null || _capturando) return;
    _capturando = true;
    try {
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 8),
        ),
      );
      await _procesarPosicion(rutaId, pos);
    } catch (_) {
      // Sin fix en este tick (túnel, interiores, GPS apagado):
      // se omite y el siguiente tick reintenta. El vacío queda visible
      // como "pérdida de señal" por la diferencia de timestamps.
    } finally {
      _capturando = false;
    }
  }

  Future<void> _procesarPosicion(String rutaId, Position pos) async {
    final detenido = pos.speed < kVelocidadDetenidoMs;
    String? tipoAnomalia;
    int? duracionParada;

    if (detenido) {
      _inicioParada ??= DateTime.now();
      _posicionParadaInicial ??= pos;
      final segundosDetenido = DateTime.now().difference(_inicioParada!).inSeconds;
      if (segundosDetenido >= kUmbralParadaSegundos) {
        tipoAnomalia = 'parada';
        duracionParada = segundosDetenido;
      }
    } else {
      _inicioParada = null;
      _posicionParadaInicial = null;
    }

    final punto = PuntoGpsModel(
      id: _uuid.v4(),
      rutaId: rutaId,
      lat: pos.latitude,
      lng: pos.longitude,
      velocidadKmh: pos.speed * 3.6,
      timestamp: DateTime.now(),
      origen: _connectivity.enLinea ? 'online' : 'offline',
      esAnomalia: tipoAnomalia != null,
      tipoAnomalia: tipoAnomalia,
      duracionParadaSegundos: duracionParada,
    );

    // Siempre se guarda primero en la cola local (offline-first):
    // así ningún punto se pierde aunque falle la subida.
    // La subida la hace el tick de 1 s (_subirPendientes).
    await _queue.agregar(punto);
  }

  /// Un tick de subida: envía en UN SOLO LOTE (WriteBatch) los puntos
  /// pendientes de la ruta activa y actualiza el marcador en vivo
  /// (ultimaLat/ultimaLng) para el mapa del panel web.
  Future<void> _subirPendientes() async {
    final rutaId = _rutaActivaId;
    if (rutaId == null || _subiendo || !_connectivity.enLinea) return;
    _subiendo = true;
    try {
      if (!await _rutaSigueExistiendo(rutaId)) return;
      final pendientes = _queue.pendientes
          .where((p) => p.rutaId == rutaId)
          .take(kMaxPuntosPorLote)
          .toList();
      if (pendientes.isEmpty) return;

      await _rutaRepository.registrarPuntosGpsLote(
        rutaId,
        [for (final p in pendientes) p.toMap()],
      );
      for (final p in pendientes) {
        await _queue.marcarSincronizado(p.id);
      }

      // Marcador en vivo del panel (1 escritura por segundo).
      final ultimo = pendientes.last;
      try {
        await _rutaRepository.actualizarUbicacion(
            rutaId, ultimo.lat, ultimo.lng);
      } catch (_) {
        // Si falla, los puntos ya quedaron respaldados en Firestore.
      }
    } catch (_) {
      // Permanece en la cola; el siguiente tick o SyncService reintenta.
    } finally {
      _subiendo = false;
    }
  }

  /// Verifica (con caché de 60 s) que la ruta siga existiendo antes de
  /// subir, para no recrear documentos fantasma eliminados por el admin.
  Future<bool> _rutaSigueExistiendo(String rutaId) async {
    final ahora = DateTime.now();
    if (_rutaExisteCache != null &&
        _rutaExisteCuando != null &&
        ahora.difference(_rutaExisteCuando!) < kRevalidarRutaCada) {
      return _rutaExisteCache!;
    }
    final existe = await _rutaRepository.existeRuta(rutaId);
    _rutaExisteCache = existe;
    _rutaExisteCuando = ahora;
    return existe;
  }
}
