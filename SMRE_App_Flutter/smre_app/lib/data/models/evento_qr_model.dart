enum TipoEventoQR {
  registroCDL,
  asignacionBus,
  entregaRecinto,
  recogidaBus,
  retornoCDL,
}

String tipoEventoQRToString(TipoEventoQR e) => e.name;

TipoEventoQR tipoEventoQRFromString(String v) => TipoEventoQR.values.firstWhere(
      (e) => e.name == v,
      orElse: () => TipoEventoQR.registroCDL,
    );

enum EstadoEventoQR { pendiente, procesado, sync, error }

class EventoQRModel {
  final String id;
  final String codigoQr;
  final TipoEventoQR tipoEvento;
  final String operadorId;
  final String operadorNombre;
  final String? rutaId;
  final String? busId;
  final String? recintoId;
  final double? lat;
  final double? lng;
  final DateTime timestamp;
  final String origen;
  final String? notas;
  bool sincronizado;
  final String? fotoPath;

  EventoQRModel({
    required this.id,
    required this.codigoQr,
    required this.tipoEvento,
    required this.operadorId,
    required this.operadorNombre,
    this.rutaId,
    this.busId,
    this.recintoId,
    this.lat,
    this.lng,
    DateTime? timestamp,
    this.origen = 'offline',
    this.notas,
    this.sincronizado = false,
    this.fotoPath,
  }) : timestamp = timestamp ?? DateTime.now();

  factory EventoQRModel.fromMap(String id, Map<String, dynamic> map) {
    return EventoQRModel(
      id: id,
      codigoQr: map['codigoQr'] as String? ?? '',
      tipoEvento: tipoEventoQRFromString(map['tipoEvento'] as String? ?? 'registroCDL'),
      operadorId: map['operadorId'] as String? ?? '',
      operadorNombre: map['operadorNombre'] as String? ?? '',
      rutaId: map['rutaId'] as String?,
      busId: map['busId'] as String?,
      recintoId: map['recintoId'] as String?,
      lat: (map['lat'] as num?)?.toDouble(),
      lng: (map['lng'] as num?)?.toDouble(),
      timestamp: map['timestamp'] != null
          ? DateTime.parse(map['timestamp'] as String)
          : DateTime.now(),
      origen: map['origen'] as String? ?? 'offline',
      notas: map['notas'] as String?,
      sincronizado: map['sincronizado'] as bool? ?? false,
      fotoPath: map['fotoPath'] as String?,
    );
  }

  Map<String, dynamic> toMap() => {
        'codigoQr': codigoQr,
        'tipoEvento': tipoEventoQRToString(tipoEvento),
        'operadorId': operadorId,
        'operadorNombre': operadorNombre,
        'rutaId': rutaId,
        'busId': busId,
        'recintoId': recintoId,
        'lat': lat,
        'lng': lng,
        'timestamp': timestamp.toIso8601String(),
        'origen': origen,
        'notas': notas,
        'sincronizado': sincronizado,
        'fotoPath': fotoPath,
      };

  bool get esRegistroCDL => tipoEvento == TipoEventoQR.registroCDL;
  bool get esAsignacionBus => tipoEvento == TipoEventoQR.asignacionBus;
  bool get esEntregaRecinto => tipoEvento == TipoEventoQR.entregaRecinto;
  bool get esRecogidaBus => tipoEvento == TipoEventoQR.recogidaBus;
  bool get esRetornoCDL => tipoEvento == TipoEventoQR.retornoCDL;
}