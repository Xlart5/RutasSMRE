enum EstadoMaleta { armada, enTransito, entregada, enUso, recolectada, retornada }

EstadoMaleta estadoMaletaFromString(String v) => EstadoMaleta.values.firstWhere(
      (e) => e.name == v,
      orElse: () => EstadoMaleta.armada,
    );

class MaletaModel {
  final String codigoQr;
  final String recintoDestinoId;
  final String recintoDestinoNombre;
  final String choferAsignadoId;
  final EstadoMaleta estado;
  final DateTime? horaEntrega;
  final DateTime? horaRecojo;
  final bool coincideAsignacion;

  const MaletaModel({
    required this.codigoQr,
    required this.recintoDestinoId,
    required this.recintoDestinoNombre,
    required this.choferAsignadoId,
    required this.estado,
    this.horaEntrega,
    this.horaRecojo,
    this.coincideAsignacion = true,
  });

  factory MaletaModel.fromMap(String id, Map<String, dynamic> map) {
    return MaletaModel(
      codigoQr: id,
      recintoDestinoId: map['recintoDestinoId'] as String? ?? '',
      recintoDestinoNombre: map['recintoDestinoNombre'] as String? ?? '',
      choferAsignadoId: map['choferAsignadoId'] as String? ?? '',
      estado: estadoMaletaFromString(map['estado'] as String? ?? 'armada'),
      horaEntrega: map['horaEntrega'] != null ? DateTime.parse(map['horaEntrega'] as String) : null,
      horaRecojo: map['horaRecojo'] != null ? DateTime.parse(map['horaRecojo'] as String) : null,
      coincideAsignacion: map['coincideAsignacion'] as bool? ?? true,
    );
  }

  Map<String, dynamic> toMap() => {
        'recintoDestinoId': recintoDestinoId,
        'recintoDestinoNombre': recintoDestinoNombre,
        'choferAsignadoId': choferAsignadoId,
        'estado': estado.name,
        'horaEntrega': horaEntrega?.toIso8601String(),
        'horaRecojo': horaRecojo?.toIso8601String(),
        'coincideAsignacion': coincideAsignacion,
      };
}
