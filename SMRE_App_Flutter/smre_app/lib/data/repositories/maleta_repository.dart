import 'package:cloud_firestore/cloud_firestore.dart';

import '../models/maleta_model.dart';

class ResultadoEscaneo {
  final bool exitoso;
  final bool coincideAsignacion;
  final String mensaje;
  final MaletaModel? maleta;

  ResultadoEscaneo({
    required this.exitoso,
    required this.coincideAsignacion,
    required this.mensaje,
    this.maleta,
  });
}

class MaletaRepository {
  final FirebaseFirestore _firestore;
  MaletaRepository({FirebaseFirestore? firestore}) : _firestore = firestore ?? FirebaseFirestore.instance;

  CollectionReference<Map<String, dynamic>> get _maletas => _firestore.collection('maletas_electorales');

  Stream<List<MaletaModel>> maletasDeChofer(String choferId) {
    return _maletas
        .where('choferAsignadoId', isEqualTo: choferId)
        .snapshots()
        .map((snap) => snap.docs.map((d) => MaletaModel.fromMap(d.id, d.data())).toList());
  }

  /// Registra la entrega de una maleta electoral en un recinto.
  /// Si el código escaneado no corresponde al chofer, igual se registra
  /// pero se marca `coincideAsignacion = false` para que se dispare la alerta
  /// correspondiente (ver Cloud Functions).
  Future<ResultadoEscaneo> registrarEntrega({
    required String codigoQr,
    required String choferId,
    required String recintoActualId,
  }) async {
    final doc = await _maletas.doc(codigoQr).get();
    if (!doc.exists) {
      return ResultadoEscaneo(
        exitoso: false,
        coincideAsignacion: false,
        mensaje: 'El código escaneado no corresponde a ninguna maleta registrada.',
      );
    }

    final maleta = MaletaModel.fromMap(doc.id, doc.data()!);
    final coincide = maleta.choferAsignadoId == choferId;

    await _maletas.doc(codigoQr).update({
      'estado': 'entregada',
      'horaEntrega': DateTime.now().toIso8601String(),
      'coincideAsignacion': coincide,
    });

    return ResultadoEscaneo(
      exitoso: true,
      coincideAsignacion: coincide,
      mensaje: coincide
          ? 'Maleta entregada correctamente en ${maleta.recintoDestinoNombre}.'
          : 'Atención: esta maleta no estaba asignada a su ruta. Se notificó a monitorización.',
      maleta: maleta,
    );
  }

  Future<ResultadoEscaneo> registrarRecojo({
    required String codigoQr,
    required String choferId,
  }) async {
    final doc = await _maletas.doc(codigoQr).get();
    if (!doc.exists) {
      return ResultadoEscaneo(
        exitoso: false,
        coincideAsignacion: false,
        mensaje: 'El código escaneado no corresponde a ninguna maleta registrada.',
      );
    }
    final maleta = MaletaModel.fromMap(doc.id, doc.data()!);
    final coincide = maleta.choferAsignadoId == choferId;

    await _maletas.doc(codigoQr).update({
      'estado': 'recolectada',
      'horaRecojo': DateTime.now().toIso8601String(),
      'coincideAsignacion': coincide,
    });

    return ResultadoEscaneo(
      exitoso: true,
      coincideAsignacion: coincide,
      mensaje: coincide
          ? 'Maleta recogida correctamente.'
          : 'Atención: esta maleta no le fue asignada. Se notificó a monitorización.',
      maleta: maleta,
    );
  }
}
