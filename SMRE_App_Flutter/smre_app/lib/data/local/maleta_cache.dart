import 'package:hive_flutter/hive_flutter.dart';

/// Caché local (Hive) del estado de las maletas electorales.
///
/// Permite validar la máquina de estados de los escaneos QR incluso
/// sin conexión: al escanear se consulta el último estado conocido y,
/// al validar el evento, se actualiza de inmediato (optimista) para que
/// los escaneos consecutivos sean consistentes. SyncService mantiene
/// esta caché sincronizada con Firestore.
class MaletaCache {
  static const String boxName = 'maletas_estado';

  static Future<void> init() async {
    await Hive.openBox(boxName);
  }

  Box get _box => Hive.box(boxName);

  /// Estado guardado de una maleta: {estado, choferAsignadoId, recintoEntregaId, busId}.
  Map<String, dynamic>? obtener(String codigoQr) {
    final v = _box.get(codigoQr);
    if (v is Map) {
      return v.map((k, value) => MapEntry(k.toString(), value));
    }
    return null;
  }

  Future<void> guardar(String codigoQr, Map<String, dynamic> estado) async {
    await _box.put(codigoQr, estado);
  }

  Future<void> eliminar(String codigoQr) => _box.delete(codigoQr);

  Future<void> limpiar() => _box.clear();

  Iterable<String> get codigos => _box.keys.map((k) => k.toString());

  /// Generación del sistema de maletas: cuando el admin reinicia las maletas
  /// se publica una nueva generación; los dispositivos detectan el cambio y
  /// limpian su caché local automáticamente.
  static const String _genKey = '__reset_gen__';

  String? get gen => _box.get(_genKey) as String?;

  Future<void> guardarGen(String valor) => _box.put(_genKey, valor);
}
