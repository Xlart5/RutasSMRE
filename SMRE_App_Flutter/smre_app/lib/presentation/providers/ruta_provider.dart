import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/models/alerta_model.dart';
import '../../data/models/maleta_model.dart';
import '../../data/models/ruta_model.dart';
import 'auth_provider.dart';
import 'core_providers.dart';

/// Ruta activa del chofer que inició sesión (usada en la app móvil).
final rutaActivaProvider = StreamProvider<RutaModel?>((ref) {
  final perfilAsync = ref.watch(perfilUsuarioProvider);
  return perfilAsync.when(
    data: (perfil) {
      if (perfil == null) return Stream.value(null);
      return ref.watch(rutaRepositoryProvider).rutaActivaDeChofer(perfil.uid);
    },
    loading: () => Stream.value(null),
    error: (_, __) => Stream.value(null),
  );
});

/// Todas las rutas activas del municipio (opcional), para el panel web.
final rutasActivasProvider =
    StreamProvider.family<List<RutaModel>, String?>((ref, municipio) {
  return ref.watch(rutaRepositoryProvider).rutasActivas(municipio: municipio);
});

final maletasDeChoferProvider = StreamProvider.family<List<MaletaModel>, String>((ref, choferId) {
  return ref.watch(maletaRepositoryProvider).maletasDeChofer(choferId);
});

final alertasActivasProvider = StreamProvider<List<AlertaModel>>((ref) {
  return ref.watch(alertaRepositoryProvider).alertasActivas();
});

final historialChoferProvider = StreamProvider.family<List<RutaModel>, String>((ref, choferId) {
  return ref.watch(rutaRepositoryProvider).historialPorChofer(choferId);
});

/// Recorrido real de una ruta (puntos GPS registrados, ordenados por tiempo).
/// Se usa para dibujar el trazo del vehículo sobre el mapa.
final recorridoRealProvider =
    StreamProvider.family<List<Map<String, dynamic>>, String>((ref, rutaId) {
  return ref.watch(rutaRepositoryProvider).timelineDeRuta(rutaId);
});
