enum EstadoRuta { asignada, enTransito, enRecinto, retorno, finalizada }
enum TipoRuta { ida, vuelta }

EstadoRuta estadoRutaFromString(String v) => EstadoRuta.values.firstWhere(
      (e) => e.name == v,
      orElse: () => EstadoRuta.asignada,
    );

class RecintoParada {
  final String recintoId;
  final String nombre;
  final double lat;
  final double lng;
  final bool completado;
  final DateTime? horaLlegada;

  const RecintoParada({
    required this.recintoId,
    required this.nombre,
    required this.lat,
    required this.lng,
    this.completado = false,
    this.horaLlegada,
  });

  factory RecintoParada.fromMap(Map<String, dynamic> map) {
    return RecintoParada(
      recintoId: map['recintoId'] as String,
      nombre: map['nombre'] as String? ?? '',
      lat: (map['lat'] as num).toDouble(),
      lng: (map['lng'] as num).toDouble(),
      completado: map['completado'] as bool? ?? false,
      horaLlegada: map['horaLlegada'] != null
          ? DateTime.parse(map['horaLlegada'] as String)
          : null,
    );
  }

  Map<String, dynamic> toMap() => {
        'recintoId': recintoId,
        'nombre': nombre,
        'lat': lat,
        'lng': lng,
        'completado': completado,
        'horaLlegada': horaLlegada?.toIso8601String(),
      };
}

class RutaModel {
  final String id;
  final String choferId;
  final String choferNombre;
  final String municipio;
  final TipoRuta tipo;
  final EstadoRuta estado;
  final List<RecintoParada> recintos;
  final DateTime creadaEn;
  final DateTime? iniciadaEn;
  final DateTime? finalizadaEn;
  final double? ultimaLat;
  final double? ultimaLng;
  final DateTime? ultimaActualizacion;

  const RutaModel({
    required this.id,
    required this.choferId,
    required this.choferNombre,
    required this.municipio,
    required this.tipo,
    required this.estado,
    required this.recintos,
    required this.creadaEn,
    this.iniciadaEn,
    this.finalizadaEn,
    this.ultimaLat,
    this.ultimaLng,
    this.ultimaActualizacion,
  });

  factory RutaModel.fromMap(String id, Map<String, dynamic> map) {
    return RutaModel(
      id: id,
      choferId: map['choferId'] as String? ?? '',
      choferNombre: map['choferNombre'] as String? ?? '',
      municipio: map['municipio'] as String? ?? '',
      tipo: (map['tipo'] as String? ?? 'ida') == 'vuelta' ? TipoRuta.vuelta : TipoRuta.ida,
      estado: estadoRutaFromString(map['estado'] as String? ?? 'asignada'),
      recintos: (map['recintos'] as List<dynamic>? ?? [])
          .map((r) => RecintoParada.fromMap(r as Map<String, dynamic>))
          .toList(),
      creadaEn: map['creadaEn'] != null
          ? DateTime.parse(map['creadaEn'] as String)
          : DateTime.now(),
      iniciadaEn: map['iniciadaEn'] != null ? DateTime.parse(map['iniciadaEn'] as String) : null,
      finalizadaEn: map['finalizadaEn'] != null ? DateTime.parse(map['finalizadaEn'] as String) : null,
      ultimaLat: (map['ultimaLat'] as num?)?.toDouble(),
      ultimaLng: (map['ultimaLng'] as num?)?.toDouble(),
      ultimaActualizacion: map['ultimaActualizacion'] != null
          ? DateTime.parse(map['ultimaActualizacion'] as String)
          : null,
    );
  }

  Map<String, dynamic> toMap() => {
        'choferId': choferId,
        'choferNombre': choferNombre,
        'municipio': municipio,
        'tipo': tipo == TipoRuta.vuelta ? 'vuelta' : 'ida',
        'estado': estado.name,
        'recintos': recintos.map((r) => r.toMap()).toList(),
        'creadaEn': creadaEn.toIso8601String(),
        'iniciadaEn': iniciadaEn?.toIso8601String(),
        'finalizadaEn': finalizadaEn?.toIso8601String(),
        'ultimaLat': ultimaLat,
        'ultimaLng': ultimaLng,
        'ultimaActualizacion': ultimaActualizacion?.toIso8601String(),
      };

  int get recintosCompletados => recintos.where((r) => r.completado).length;
}
