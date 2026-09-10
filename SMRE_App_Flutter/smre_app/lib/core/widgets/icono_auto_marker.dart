import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

/// Genera íconos de marcador con forma de auto (estilo rastreo GPS)
/// dibujados en runtime sobre un canvas, sin necesidad de assets.
/// Se cachean por color para no regenerarlos en cada frame.
class IconoAutoMarker {
  static const int _tamano = 56;
  static final Map<int, BitmapDescriptor> _cache = {};

  static Future<BitmapDescriptor> obtener(Color color) async {
    final clave = color.toARGB32();
    final cacheado = _cache[clave];
    if (cacheado != null) return cacheado;
    final creado = await _crear(color);
    _cache[clave] = creado;
    return creado;
  }

  /// Marcador genérico con cualquier glifo (p. ej. el CDL con un almacén).
  static Future<BitmapDescriptor> crearConGlyph(
    Color color,
    IconData glyph, {
    double tamano = 60,
    double tamanoFuente = 28,
  }) {
    final clave = Object.hash(color.toARGB32(), glyph.codePoint, tamano.round());
    final cacheado = _cache[clave];
    if (cacheado != null) return Future.value(cacheado);
    return _dibujar(color, glyph, tamano, tamanoFuente).then((d) {
      _cache[clave] = d;
      return d;
    });
  }

  static Future<BitmapDescriptor> _crear(Color color) {
    return _dibujar(color, Icons.directions_car_rounded, _tamano.toDouble(), 27);
  }

  static Future<BitmapDescriptor> _dibujar(
    Color color,
    IconData glyph,
    double tamano,
    double tamanoFuente,
  ) async {
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    final centro = Offset(tamano / 2, tamano / 2);
    final radio = tamano / 2 - 8;

    // Sombra proyectada (profundidad).
    canvas.drawCircle(
      centro + const Offset(0, 4),
      radio + 2,
      ui.Paint()
        ..color = Colors.black.withValues(alpha: 0.30)
        ..maskFilter = const ui.MaskFilter.blur(ui.BlurStyle.normal, 6),
    );

    // Círculo exterior blanco (borde).
    canvas.drawCircle(centro, radio, ui.Paint()..color = Colors.white);
    // Círculo interior con el color indicado.
    canvas.drawCircle(centro, radio - 4, ui.Paint()..color = color);

    // Glifo con la fuente MaterialIcons (empaquetada en la app).
    final tp = TextPainter(
      text: TextSpan(
        text: String.fromCharCode(glyph.codePoint),
        style: TextStyle(
          fontFamily: glyph.fontFamily,
          package: glyph.fontPackage,
          fontSize: tamanoFuente,
          color: Colors.white,
        ),
      ),
      textDirection: TextDirection.ltr,
    )..layout();
    tp.paint(canvas, centro - Offset(tp.width / 2, tp.height / 2));

    final picture = recorder.endRecording();
    final imagen = await picture.toImage(tamano.round(), tamano.round());
    final bytes = await imagen.toByteData(format: ui.ImageByteFormat.png);
    return BitmapDescriptor.fromBytes(bytes!.buffer.asUint8List());
  }
}
