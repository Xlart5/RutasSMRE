import 'package:cloud_firestore/cloud_firestore.dart';

import '../models/alerta_model.dart';

class AlertaRepository {
  final FirebaseFirestore _firestore;
  AlertaRepository({FirebaseFirestore? firestore}) : _firestore = firestore ?? FirebaseFirestore.instance;

  CollectionReference<Map<String, dynamic>> get _alertas => _firestore.collection('alertas');

  Stream<List<AlertaModel>> alertasActivas() {
    return _alertas
        .where('resuelto', isEqualTo: false)
        .orderBy('timestamp', descending: true)
        .snapshots()
        .map((snap) => snap.docs.map((d) => AlertaModel.fromMap(d.id, d.data())).toList());
  }

  Future<void> crearAlerta(AlertaModel alerta) {
    return _alertas.add(alerta.toMap());
  }

  Future<void> resolver(String alertaId) {
    return _alertas.doc(alertaId).update({'resuelto': true});
  }
}
