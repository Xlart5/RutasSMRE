class PuntoGps {
  final String eventId;
  final String choferId;
  final String? rutaId;
  final double latitud;
  final double longitud;
  final double velocidadKmh;
  final double? precisionMetros;
  final int? bateriaPct;
  final bool conectado;
  final DateTime timestampEvento;

  PuntoGps({
    required this.eventId,
    required this.choferId,
    this.rutaId,
    required this.latitud,
    required this.longitud,
    this.velocidadKmh = 0,
    this.precisionMetros,
    this.bateriaPct,
    this.conectado = true,
    required this.timestampEvento,
  });

  /// JSON que espera el backend (POST /gps/punto)
  Map<String, dynamic> toApiJson() => {
        'eventId': eventId,
        'choferId': choferId,
        if (rutaId != null && rutaId!.isNotEmpty) 'rutaId': rutaId,
        'latitud': latitud,
        'longitud': longitud,
        'velocidadKmh': velocidadKmh,
        if (precisionMetros != null) 'precisionMetros': precisionMetros,
        if (bateriaPct != null) 'bateriaPct': bateriaPct,
        'conectado': conectado,
        'timestampEvento': timestampEvento.toUtc().toIso8601String(),
      };

  /// Mapa para guardar en SQLite local
  Map<String, dynamic> toDbMap() => {
        'event_id': eventId,
        'chofer_id': choferId,
        'ruta_id': rutaId,
        'latitud': latitud,
        'longitud': longitud,
        'velocidad_kmh': velocidadKmh,
        'precision_metros': precisionMetros,
        'bateria_pct': bateriaPct,
        'conectado': conectado ? 1 : 0,
        'timestamp_evento': timestampEvento.toUtc().toIso8601String(),
        'enviado': 0,
      };

  factory PuntoGps.fromDbMap(Map<String, dynamic> m) => PuntoGps(
        eventId: m['event_id'] as String,
        choferId: m['chofer_id'] as String,
        rutaId: m['ruta_id'] as String?,
        latitud: (m['latitud'] as num).toDouble(),
        longitud: (m['longitud'] as num).toDouble(),
        velocidadKmh: (m['velocidad_kmh'] as num?)?.toDouble() ?? 0,
        precisionMetros: (m['precision_metros'] as num?)?.toDouble(),
        bateriaPct: m['bateria_pct'] as int?,
        conectado: (m['conectado'] as int? ?? 1) == 1,
        timestampEvento: DateTime.parse(m['timestamp_evento'] as String),
      );
}
