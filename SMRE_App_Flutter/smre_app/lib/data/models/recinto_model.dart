class RecintoModel {
  final String id;

  /// Número consecutivo del recinto dentro del proceso electoral,
  /// asignado por el administrador para agilizar la referencia y asignación.
  final int? codigo;
  final String nombre;
  final String municipio;
  final String provincia;
  final double lat;
  final double lng;

  const RecintoModel({
    required this.id,
    this.codigo,
    required this.nombre,
    required this.municipio,
    this.provincia = '',
    required this.lat,
    required this.lng,
  });

  factory RecintoModel.fromMap(String id, Map<String, dynamic> map) {
    return RecintoModel(
      id: id,
      codigo: (map['codigo'] as num?)?.toInt(),
      nombre: map['nombre'] as String? ?? '',
      municipio: map['municipio'] as String? ?? '',
      provincia: map['provincia'] as String? ?? '',
      lat: (map['lat'] as num).toDouble(),
      lng: (map['lng'] as num).toDouble(),
    );
  }

  Map<String, dynamic> toMap() => {
        if (codigo != null) 'codigo': codigo,
        'nombre': nombre,
        'municipio': municipio,
        'provincia': provincia,
        'lat': lat,
        'lng': lng,
      };

  /// Etiqueta legible: "Nº 3 — Nombre".
  String get etiqueta => codigo != null ? 'Nº $codigo — $nombre' : nombre;
}
