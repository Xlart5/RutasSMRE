import 'package:hive_flutter/hive_flutter.dart';

import '../models/punto_gps_model.dart';

/// Cola local de puntos GPS pendientes de sincronizar con Firestore.
/// Es el corazón del comportamiento "offline-first" del SMRE: mientras
/// no haya conexión, cada punto capturado se guarda aquí; el
/// [SyncService] se encarga de subirlos cuando la conexión regresa.
class OfflineQueue {
  static const String boxName = 'puntos_gps_pendientes';

  static Future<void> init() async {
    Hive.registerAdapter(PuntoGpsModelAdapter());
    await Hive.openBox<PuntoGpsModel>(boxName);
  }

  Box<PuntoGpsModel> get _box => Hive.box<PuntoGpsModel>(boxName);

  Future<void> agregar(PuntoGpsModel punto) async {
    await _box.put(punto.id, punto);
  }

  List<PuntoGpsModel> get pendientes =>
      _box.values.where((p) => !p.sincronizado).toList()
        ..sort((a, b) => a.timestamp.compareTo(b.timestamp));

  int get cantidadPendiente => pendientes.length;

  Future<void> marcarSincronizado(String id) async {
    final punto = _box.get(id);
    if (punto != null) {
      punto.sincronizado = true;
      await _box.put(id, punto);
    }
  }

  /// Limpia puntos ya sincronizados con más de 7 días de antigüedad,
  /// para no acumular datos indefinidamente en el dispositivo.
  Future<void> limpiarAntiguos() async {
    final limite = DateTime.now().subtract(const Duration(days: 7));
    final aEliminar = _box.values
        .where((p) => p.sincronizado && p.timestamp.isBefore(limite))
        .map((p) => p.id)
        .toList();
    await _box.deleteAll(aEliminar);
  }

  Stream<void> get cambios => _box.watch().map((_) {});
}
