import 'dart:async';
import 'package:hive_flutter/hive_flutter.dart';

import '../models/evento_qr_model.dart';
import '../models/evento_qr_model_adapter.dart';

/// Cola local de eventos QR pendientes de sincronizar.
/// Todos los escaneos se registran primero aquí (offline-first)
/// y se suben a Firestore cuando haya conexión.
class EscaneoQueue {
  static const String boxName = 'eventos_qr_pendientes';

  static Future<void> init() async {
    Hive.registerAdapter(EventoQRModelAdapter());
    await Hive.openBox<EventoQRModel>(boxName);
  }

  Box<EventoQRModel> get _box => Hive.box<EventoQRModel>(boxName);

  Future<void> agregar(EventoQRModel evento) async {
    await _box.put(evento.id, evento);
  }

  Future<void> agregarLista(List<EventoQRModel> eventos) async {
    await _box.putAll({for (final e in eventos) e.id: e});
  }

  List<EventoQRModel> get pendientes =>
      _box.values.where((e) => !e.sincronizado).toList()
        ..sort((a, b) => a.timestamp.compareTo(b.timestamp));

  List<EventoQRModel> get todos =>
      _box.values.toList()
        ..sort((a, b) => a.timestamp.compareTo(b.timestamp));

  List<EventoQRModel> get sincronizados =>
      _box.values.where((e) => e.sincronizado).toList();

  int get cantidadPendiente => pendientes.length;

  Future<void> marcarSincronizado(String id) async {
    final evento = _box.get(id);
    if (evento != null) {
      evento.sincronizado = true;
      await _box.put(id, evento);
    }
  }

  Future<void> marcarSincronizadosPorRuta(String rutaId) async {
    final pendientes = this.pendientes.where((e) => e.rutaId == rutaId).toList();
    for (final e in pendientes) {
      e.sincronizado = true;
      await _box.put(e.id, e);
    }
  }

  List<EventoQRModel> getPorCodigo(String codigoQr) {
    return _box.values.where((e) => e.codigoQr == codigoQr).toList();
  }

  /// Detecta re-lecturas de cámara: el MISMO código escaneado para la
  /// MISMA operación dentro de la ventana de tiempo.
  ///
  /// IMPORTANTE: el mismo QR se escanea una vez por cada etapa del ciclo
  /// (registro CDL → bus → recinto → recojo → retorno CDL), así que la
  /// duplicidad solo aplica si coincide también el tipo de evento.
  bool existeEscaneoReciente(
    String codigoQr, {
    TipoEventoQR? tipoEvento,
    Duration ventana = const Duration(minutes: 5),
  }) {
    final ahora = DateTime.now();
    final eventos = getPorCodigo(codigoQr);
    return eventos.any((e) {
      if (e.sincronizado) return false;
      if (tipoEvento != null && e.tipoEvento != tipoEvento) return false;
      final diff = ahora.difference(e.timestamp);
      return diff <= ventana;
    });
  }

  Future<void> limpiarAntiguos({Duration maxAge = const Duration(days: 30)}) async {
    final limite = DateTime.now().subtract(maxAge);
    final aEliminar = _box.values
        .where((e) => e.sincronizado && e.timestamp.isBefore(limite))
        .map((e) => e.id)
        .toList();
    await _box.deleteAll(aEliminar);
  }

  Stream<void> get cambios => _box.watch().map((_) {});
}