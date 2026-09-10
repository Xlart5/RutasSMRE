import 'dart:async';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/local/escaneo_queue.dart';
import '../../data/local/maleta_cache.dart';
import '../../data/local/offline_queue.dart';
import '../../data/local/ruta_cache.dart';
import '../../data/repositories/alerta_repository.dart';
import '../../data/repositories/auth_repository.dart';
import '../../data/repositories/maleta_repository.dart';
import '../../data/repositories/ruta_repository.dart';
import '../../data/repositories/scan_repository.dart';
import '../../services/connectivity_service.dart';
import '../../services/location_service.dart';
import '../../services/routes_service.dart';
import '../../services/sync_service.dart';

final authRepositoryProvider = Provider<AuthRepository>((ref) => AuthRepository());
final rutaRepositoryProvider = Provider<RutaRepository>((ref) => RutaRepository());
final maletaRepositoryProvider = Provider<MaletaRepository>((ref) => MaletaRepository());
final alertaRepositoryProvider = Provider<AlertaRepository>((ref) => AlertaRepository());
final scanRepositoryProvider = Provider<ScanRepository>((ref) {
  final repo = ScanRepository(
    queue: ref.watch(escaneoQueueProvider),
    maletaCache: ref.watch(maletaCacheProvider),
    connectivity: ref.watch(connectivityServiceProvider),
  );
  // Tras cada escaneo exitoso, sube los pendientes de inmediato
  // si hay conexión (se lee de forma diferida para evitar ciclos).
  repo.alRegistrarEvento = () => ref.read(syncServiceProvider).solicitarSincronizacion();
  return repo;
});

final offlineQueueProvider = Provider<OfflineQueue>((ref) => OfflineQueue());
final escaneoQueueProvider = Provider<EscaneoQueue>((ref) => EscaneoQueue());
final maletaCacheProvider = Provider<MaletaCache>((ref) => MaletaCache());

/// Configuración global del sistema (documento config/sistema):
/// ubicación del CDL, generaciones de reinicio de maletas, etc.
final configSistemaProvider = StreamProvider<Map<String, dynamic>>((ref) {
  return FirebaseFirestore.instance
      .collection('config')
      .doc('sistema')
      .snapshots()
      .map((doc) => doc.data() ?? <String, dynamic>{});
});

final connectivityServiceProvider = Provider<ConnectivityService>((ref) {
  final service = ConnectivityService();
  service.iniciar();
  ref.onDispose(service.dispose);
  return service;
});

final routesServiceProvider = Provider<RoutesService>((ref) => RoutesService(
      // API key del proyecto Firebase SMRE (Maps JavaScript + Directions).
      apiKey: const String.fromEnvironment(
        'GOOGLE_MAPS_API_KEY',
        defaultValue: 'AIzaSyCH5oplRj5fmQxzJtcR36qQNhU2U6OVoqs',
      ),
    ));

final rutaCacheProvider = Provider<RutaCache>((ref) => RutaCache());

/// Expone el estado de conectividad como stream reactivo para la UI
/// (por ejemplo, el chip "En línea / Sin conexión" de la pantalla de ruta).
final enLineaProvider = StreamProvider<bool>((ref) {
  final service = ref.watch(connectivityServiceProvider);
  return service.cambios;
});

final locationServiceProvider = Provider<LocationService>((ref) {
  return LocationService(
    queue: ref.watch(offlineQueueProvider),
    rutaRepository: ref.watch(rutaRepositoryProvider),
    connectivity: ref.watch(connectivityServiceProvider),
  );
});

final syncServiceProvider = Provider<SyncService>((ref) {
  final service = SyncService(
    queue: ref.watch(offlineQueueProvider),
    escaneoQueue: ref.watch(escaneoQueueProvider),
    rutaRepository: ref.watch(rutaRepositoryProvider),
    maletaCache: ref.watch(maletaCacheProvider),
    connectivity: ref.watch(connectivityServiceProvider),
  );
  service.iniciar();
  ref.onDispose(service.detener);
  return service;
});

/// Total de elementos pendientes de sincronizar (puntos GPS + escaneos QR),
/// para mostrar el contador en la UI.
final pendientesSyncProvider = StreamProvider<int>((ref) {
  final gpsQueue = ref.watch(offlineQueueProvider);
  final escaneoQueue = ref.watch(escaneoQueueProvider);
  int total() => gpsQueue.cantidadPendiente + escaneoQueue.cantidadPendiente;

  final controller = StreamController<int>.broadcast();
  void emitir() => controller.add(total());
  emitir();
  final s1 = gpsQueue.cambios.listen((_) => emitir());
  final s2 = escaneoQueue.cambios.listen((_) => emitir());
  ref.onDispose(() {
    s1.cancel();
    s2.cancel();
    controller.close();
  });
  return controller.stream;
});
