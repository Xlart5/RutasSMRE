import 'package:cloud_firestore/cloud_firestore.dart';

import '../models/ruta_model.dart';

class RutaRepository {
  final FirebaseFirestore _firestore;
  RutaRepository({FirebaseFirestore? firestore}) : _firestore = firestore ?? FirebaseFirestore.instance;

  CollectionReference<Map<String, dynamic>> get _rutas => _firestore.collection('rutas');

  /// Ruta activa (no finalizada) del chofer autenticado.
  Stream<RutaModel?> rutaActivaDeChofer(String choferId) {
    return _rutas
        .where('choferId', isEqualTo: choferId)
        .where('estado', whereNotIn: ['finalizada'])
        .limit(1)
        .snapshots()
        .map((snap) {
      if (snap.docs.isEmpty) return null;
      final doc = snap.docs.first;
      return RutaModel.fromMap(doc.id, doc.data());
    });
  }

  /// Escucha el documento de una ruta específica (para detectar su eliminación).
  Stream<DocumentSnapshot<Map<String, dynamic>>> escucharRuta(String rutaId) {
    return _rutas.doc(rutaId).snapshots();
  }

  /// Todas las rutas activas, para el panel de monitorización en tiempo real.
  Stream<List<RutaModel>> rutasActivas({String? municipio}) {
    Query<Map<String, dynamic>> q = _rutas.where('estado', whereNotIn: ['finalizada']);
    if (municipio != null && municipio.isNotEmpty) {
      q = q.where('municipio', isEqualTo: municipio);
    }
    return q.snapshots().map(
          (snap) => snap.docs.map((d) => RutaModel.fromMap(d.id, d.data())).toList(),
        );
  }

  Stream<List<RutaModel>> historialPorChofer(String choferId, {int limite = 30}) {
    return _rutas
        .where('choferId', isEqualTo: choferId)
        .orderBy('creadaEn', descending: true)
        .limit(limite)
        .snapshots()
        .map((snap) => snap.docs.map((d) => RutaModel.fromMap(d.id, d.data())).toList());
  }

  Future<void> actualizarUbicacion(String rutaId, double lat, double lng) {
    return _rutas.doc(rutaId).update({
      'ultimaLat': lat,
      'ultimaLng': lng,
      'ultimaActualizacion': DateTime.now().toIso8601String(),
    });
  }

  Future<void> marcarRecintoCompletado(String rutaId, String recintoId, List<RecintoParada> recintosActualizados) {
    return _rutas.doc(rutaId).update({
      'recintos': recintosActualizados.map((r) => r.toMap()).toList(),
    });
  }

  Future<void> cambiarEstado(String rutaId, EstadoRuta estado) {
    final data = <String, dynamic>{'estado': estado.name};
    if (estado == EstadoRuta.enTransito) {
      data['iniciadaEn'] = DateTime.now().toIso8601String();
    }
    if (estado == EstadoRuta.finalizada) {
      data['finalizadaEn'] = DateTime.now().toIso8601String();
    }
    return _rutas.doc(rutaId).update(data);
  }

  Future<String> crearRuta(RutaModel ruta) async {
    final doc = await _rutas.add(ruta.toMap());
    return doc.id;
  }

  CollectionReference<Map<String, dynamic>> puntosGpsDe(String rutaId) =>
      _rutas.doc(rutaId).collection('puntos_gps');

  /// Verifica que la ruta siga existiendo (para no recrear documentos
  /// fantasma al subir puntos de rutas eliminadas por el admin).
  Future<bool> existeRuta(String rutaId) async {
    try {
      final doc = await _rutas.doc(rutaId).get();
      return doc.exists;
    } catch (_) {
      return true; // si no se puede verificar, no se descarta
    }
  }

  Future<void> registrarPuntoGps(String rutaId, Map<String, dynamic> punto) {
    return puntosGpsDe(rutaId).add(punto);
  }

  /// Sube un lote de puntos GPS en una sola ida y vuelta de red
  /// (WriteBatch). Se factura 1 escritura por punto, igual que uno por
  /// uno, pero con una fracción de la latencia: es lo que permite el
  /// seguimiento de alta frecuencia (subida cada 1 s).
  /// Máximo 500 operaciones por lote (límite de Firestore).
  Future<void> registrarPuntosGpsLote(
      String rutaId, List<Map<String, dynamic>> puntos) {
    final batch = _firestore.batch();
    final col = puntosGpsDe(rutaId);
    for (final p in puntos) {
      batch.set(col.doc(), p);
    }
    return batch.commit();
  }

  Stream<List<Map<String, dynamic>>> timelineDeRuta(String rutaId) {
    return puntosGpsDe(rutaId).orderBy('timestamp').snapshots().map(
          (snap) => snap.docs.map((d) => {'id': d.id, ...d.data()}).toList(),
        );
  }
}
