import 'package:hive/hive.dart';

/// Tipo de evento asociado a un punto GPS.
enum TipoEventoGps { normal, parada, desvio, sinSenal }

class PuntoGpsModel {
  final String id;
  final String rutaId;
  final double lat;
  final double lng;
  final double velocidadKmh;
  final DateTime timestamp;
  final String origen; // 'online' | 'offline'
  final bool esAnomalia;
  final String? tipoAnomalia; // parada | desvio | sin_senal
  final int? duracionParadaSegundos;
  bool sincronizado;

  PuntoGpsModel({
    required this.id,
    required this.rutaId,
    required this.lat,
    required this.lng,
    required this.velocidadKmh,
    required this.timestamp,
    required this.origen,
    this.esAnomalia = false,
    this.tipoAnomalia,
    this.duracionParadaSegundos,
    this.sincronizado = false,
  });

  factory PuntoGpsModel.fromMap(String id, Map<String, dynamic> map) {
    return PuntoGpsModel(
      id: id,
      rutaId: map['rutaId'] as String? ?? '',
      lat: (map['lat'] as num).toDouble(),
      lng: (map['lng'] as num).toDouble(),
      velocidadKmh: (map['velocidadKmh'] as num?)?.toDouble() ?? 0,
      timestamp: DateTime.parse(map['timestamp'] as String),
      origen: map['origen'] as String? ?? 'online',
      esAnomalia: map['esAnomalia'] as bool? ?? false,
      tipoAnomalia: map['tipoAnomalia'] as String?,
      duracionParadaSegundos: map['duracionParadaSegundos'] as int?,
      sincronizado: true,
    );
  }

  Map<String, dynamic> toMap() {
    return {
      'rutaId': rutaId,
      'lat': lat,
      'lng': lng,
      'velocidadKmh': velocidadKmh,
      'timestamp': timestamp.toIso8601String(),
      'origen': origen,
      'esAnomalia': esAnomalia,
      'tipoAnomalia': tipoAnomalia,
      'duracionParadaSegundos': duracionParadaSegundos,
    };
  }
}

class PuntoGpsModelAdapter extends TypeAdapter<PuntoGpsModel> {
  @override
  final int typeId = 1;

  @override
  PuntoGpsModel read(BinaryReader reader) {
    final numOfFields = reader.readByte();
    final fields = <int, dynamic>{};
    for (int i = 0; i < numOfFields; i++) {
      fields[reader.readByte()] = reader.read();
    }
    return PuntoGpsModel(
      id: fields[0] as String,
      rutaId: fields[1] as String,
      lat: fields[2] as double,
      lng: fields[3] as double,
      velocidadKmh: fields[4] as double,
      timestamp: fields[5] as DateTime,
      origen: fields[6] as String,
      esAnomalia: fields[7] as bool,
      tipoAnomalia: fields[8] as String?,
      duracionParadaSegundos: fields[9] as int?,
      sincronizado: fields[10] as bool,
    );
  }

  @override
  void write(BinaryWriter writer, PuntoGpsModel obj) {
    writer
      ..writeByte(11)
      ..writeByte(0)
      ..write(obj.id)
      ..writeByte(1)
      ..write(obj.rutaId)
      ..writeByte(2)
      ..write(obj.lat)
      ..writeByte(3)
      ..write(obj.lng)
      ..writeByte(4)
      ..write(obj.velocidadKmh)
      ..writeByte(5)
      ..write(obj.timestamp)
      ..writeByte(6)
      ..write(obj.origen)
      ..writeByte(7)
      ..write(obj.esAnomalia)
      ..writeByte(8)
      ..write(obj.tipoAnomalia)
      ..writeByte(9)
      ..write(obj.duracionParadaSegundos)
      ..writeByte(10)
      ..write(obj.sincronizado);
  }

  @override
  int get hashCode => typeId.hashCode;

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is PuntoGpsModelAdapter &&
          runtimeType == other.runtimeType &&
          typeId == other.typeId;
}
