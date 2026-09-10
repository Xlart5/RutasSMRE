enum TipoAlerta { paradaProlongada, desvioRuta, perdidaSenal, maletaNoAsignada }

TipoAlerta tipoAlertaFromString(String v) => TipoAlerta.values.firstWhere(
      (e) => e.name == v,
      orElse: () => TipoAlerta.paradaProlongada,
    );

String tipoAlertaLabel(TipoAlerta t) {
  switch (t) {
    case TipoAlerta.paradaProlongada:
      return 'Parada prolongada';
    case TipoAlerta.desvioRuta:
      return 'Desvío de ruta';
    case TipoAlerta.perdidaSenal:
      return 'Pérdida de señal';
    case TipoAlerta.maletaNoAsignada:
      return 'Maleta no asignada';
  }
}

class AlertaModel {
  final String id;
  final String rutaId;
  final String choferNombre;
  final TipoAlerta tipo;
  final String detalle;
  final DateTime timestamp;
  final bool resuelto;

  const AlertaModel({
    required this.id,
    required this.rutaId,
    required this.choferNombre,
    required this.tipo,
    required this.detalle,
    required this.timestamp,
    this.resuelto = false,
  });

  factory AlertaModel.fromMap(String id, Map<String, dynamic> map) {
    return AlertaModel(
      id: id,
      rutaId: map['rutaId'] as String? ?? '',
      choferNombre: map['choferNombre'] as String? ?? '',
      tipo: tipoAlertaFromString(map['tipo'] as String? ?? 'paradaProlongada'),
      detalle: map['detalle'] as String? ?? '',
      timestamp: DateTime.parse(map['timestamp'] as String),
      resuelto: map['resuelto'] as bool? ?? false,
    );
  }

  Map<String, dynamic> toMap() => {
        'rutaId': rutaId,
        'choferNombre': choferNombre,
        'tipo': tipo.name,
        'detalle': detalle,
        'timestamp': timestamp.toIso8601String(),
        'resuelto': resuelto,
      };
}
