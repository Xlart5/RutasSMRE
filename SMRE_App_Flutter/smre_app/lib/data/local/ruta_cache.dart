import 'package:hive_flutter/hive_flutter.dart';

import '../models/ruta_optima_model.dart';

/// Cache PERSISTENTE (Hive) de rutas óptimas calculadas por rutaId.
///
/// Permite OFFLINE-first: el chofer descarga la ruta mientras tiene señal
/// y la sigue usando sin internet (polilíneas de calles ya descargadas,
/// paradas numeradas, distancia y duración). La ruta se regenera cada vez
/// que el vehículo avanza y se completa un recinto.
class RutaCache {
  static const String boxName = 'rutas_optimas_cache';

  static Future<void> init() async {
    await Hive.openBox(boxName);
  }

  static Box get _box => Hive.box(boxName);

  /// Guarda la lista de rutas (recomendada + alternativas) asociada a rutaId.
  static Future<void> guardar(String rutaId, List<RutaOptimaModel> rutas) async {
    await _box.put(rutaId, rutas.map((r) => r.toMap()).toList());
  }

  /// Restaura la lista de rutas (recomendada + alternativas) de una rutaId.
  /// Devuelve null si no está descargada aún.
  static List<RutaOptimaModel>? obtener(String rutaId) {
    final raw = _box.get(rutaId);
    if (raw is! List || raw.isEmpty) return null;
    return raw
        .map((m) => RutaOptimaModel.fromMap(m as Map))
        .toList()
        .cast<RutaOptimaModel>();
  }

  static Future<void> eliminar(String rutaId) => _box.delete(rutaId);

  static Future<void> limpiar() => _box.clear();
}
