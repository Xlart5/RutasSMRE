class PuntoRuta {
  final String recintoId;
  final String nombre;
  final double lat;
  final double lng;

  const PuntoRuta({
    required this.recintoId,
    required this.nombre,
    required this.lat,
    required this.lng,
  });

  Map<String, dynamic> toMap() => {
        'recintoId': recintoId,
        'nombre': nombre,
        'lat': lat,
        'lng': lng,
      };

  factory PuntoRuta.fromMap(Map<String, dynamic> map) {
    return PuntoRuta(
      recintoId: map['recintoId'] as String,
      nombre: map['nombre'] as String? ?? '',
      lat: (map['lat'] as num).toDouble(),
      lng: (map['lng'] as num).toDouble(),
    );
  }
}

class RutaOptimaModel {
  final String id;
  final List<PuntoRuta> puntos;
  final List<int> ordenOptimo;
  final double distanciaTotalMetros;
  final Duration duracionTotal;
  final List<double> polylines;

  /// 'google' si se obtuvo con Directions API (carretera real),
  /// 'local' si fue estimación offline (vecino más cercano).
  final String fuente;

  /// Rutas alternativas devueltas por Google (como "Cómo llegar").
  /// La ruta recomendada es la primera de la lista.
  final List<RutaOptimaModel> alternativas;

  const RutaOptimaModel({
    required this.id,
    required this.puntos,
    required this.ordenOptimo,
    required this.distanciaTotalMetros,
    required this.duracionTotal,
    this.polylines = const [],
    this.fuente = 'local',
    this.alternativas = const [],
  });

  RutaOptimaModel copyWith({List<RutaOptimaModel>? alternativas}) {
    return RutaOptimaModel(
      id: id,
      puntos: puntos,
      ordenOptimo: ordenOptimo,
      distanciaTotalMetros: distanciaTotalMetros,
      duracionTotal: duracionTotal,
      polylines: polylines,
      fuente: fuente,
      alternativas: alternativas ?? this.alternativas,
    );
  }

  Map<String, dynamic> toMap() => {
        'id': id,
        'puntos': puntos.map((p) => p.toMap()).toList(),
        'ordenOptimo': ordenOptimo,
        'distanciaTotalMetros': distanciaTotalMetros,
        'duracionTotalSegundos': duracionTotal.inSeconds,
        'polylines': polylines,
        'fuente': fuente,
        'alternativas': alternativas.map((a) => a.toMap()).toList(),
      };

  factory RutaOptimaModel.fromMap(Map<dynamic, dynamic> map) {
    return RutaOptimaModel(
      id: map['id'] as String? ?? '',
      puntos: ((map['puntos'] as List?) ?? [])
          .map((p) => PuntoRuta.fromMap((p as Map).cast<String, dynamic>()))
          .toList(),
      ordenOptimo: ((map['ordenOptimo'] as List?) ?? []).cast<int>(),
      distanciaTotalMetros: (map['distanciaTotalMetros'] as num?)?.toDouble() ?? 0,
      duracionTotal: Duration(seconds: (map['duracionTotalSegundos'] as num?)?.toInt() ?? 0),
      polylines: ((map['polylines'] as List?) ?? []).cast<double>(),
      fuente: map['fuente'] as String? ?? 'local',
      alternativas: ((map['alternativas'] as List?) ?? [])
          .map((a) => RutaOptimaModel.fromMap((a as Map).cast<String, dynamic>()))
          .toList(),
    );
  }

  List<PuntoRuta> get puntosOrdenados => [
        for (final i in ordenOptimo) puntos[i],
      ];
}

class LegendaRuta {
  final int indiceOrigen;
  final int indiceDestino;
  final double distanciaMetros;
  final Duration duracion;
  final List<List<double>> puntos;

  const LegendaRuta({
    required this.indiceOrigen,
    required this.indiceDestino,
    required this.distanciaMetros,
    required this.duracion,
    required this.puntos,
  });
}