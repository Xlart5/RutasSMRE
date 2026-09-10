import 'package:hive/hive.dart';

import 'evento_qr_model.dart';

class EventoQRModelAdapter extends TypeAdapter<EventoQRModel> {
  @override
  final int typeId = 2;

  @override
  EventoQRModel read(BinaryReader reader) {
    final numOfFields = reader.readByte();
    final fields = <int, dynamic>{};
    for (int i = 0; i < numOfFields; i++) {
      fields[reader.readByte()] = reader.read();
    }
    return EventoQRModel(
      id: fields[0] as String,
      codigoQr: fields[1] as String,
      tipoEvento: TipoEventoQR.values[fields[2] as int],
      operadorId: fields[3] as String,
      operadorNombre: fields[4] as String,
      rutaId: fields[5] as String?,
      busId: fields[6] as String?,
      recintoId: fields[7] as String?,
      lat: fields[8] as double?,
      lng: fields[9] as double?,
      timestamp: fields[10] as DateTime,
      origen: fields[11] as String,
      notas: fields[12] as String?,
      sincronizado: fields[13] as bool,
      fotoPath: fields[14] as String?,
    );
  }

  @override
  void write(BinaryWriter writer, EventoQRModel obj) {
    writer
      ..writeByte(15) // number of fields
      ..writeByte(0)
      ..write(obj.id)
      ..writeByte(1)
      ..write(obj.codigoQr)
      ..writeByte(2)
      ..write(obj.tipoEvento.index)
      ..writeByte(3)
      ..write(obj.operadorId)
      ..writeByte(4)
      ..write(obj.operadorNombre)
      ..writeByte(5)
      ..write(obj.rutaId)
      ..writeByte(6)
      ..write(obj.busId)
      ..writeByte(7)
      ..write(obj.recintoId)
      ..writeByte(8)
      ..write(obj.lat)
      ..writeByte(9)
      ..write(obj.lng)
      ..writeByte(10)
      ..write(obj.timestamp)
      ..writeByte(11)
      ..write(obj.origen)
      ..writeByte(12)
      ..write(obj.notas)
      ..writeByte(13)
      ..write(obj.sincronizado)
      ..writeByte(14)
      ..write(obj.fotoPath);
  }

  @override
  int get hashCode => typeId.hashCode;

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is EventoQRModelAdapter &&
          runtimeType == other.runtimeType &&
          typeId == other.typeId;
}