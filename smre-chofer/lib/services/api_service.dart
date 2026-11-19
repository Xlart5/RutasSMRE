import 'dart:convert';

import 'package:http/http.dart' as http;

import '../models/punto_gps.dart';
import 'auth_service.dart';

class ApiService {
  ApiService(this.baseUrl);

  final String baseUrl;

  /// Envía un punto individual (tiempo real) con Bearer token.
  Future<bool> enviarPunto(PuntoGps punto) async {
    final resp = await _post(
      '/gps/punto',
      punto.toApiJson(),
      const Duration(seconds: 6),
    );
    return resp != null && resp.statusCode >= 200 && resp.statusCode < 300;
  }

  /// Envía un lote de puntos acumulados offline con Bearer token.
  Future<bool> enviarLote(List<PuntoGps> puntos) async {
    if (puntos.isEmpty) return true;
    final resp = await _post(
      '/gps/batch',
      {'puntos': puntos.map((e) => e.toApiJson()).toList()},
      const Duration(seconds: 12),
    );
    return resp != null && resp.statusCode >= 200 && resp.statusCode < 300;
  }

  /// POST autenticado con reintento único tras renovar el token (401).
  Future<http.Response?> _post(
    String path,
    Object body,
    Duration timeout,
  ) async {
    for (var intento = 0; intento < 2; intento++) {
      try {
        final token = await AuthService.instance.tokenValido();
        final resp = await http
            .post(
              Uri.parse('$baseUrl$path'),
              headers: {
                'Content-Type': 'application/json',
                if (token != null) 'Authorization': 'Bearer $token',
              },
              body: jsonEncode(body),
            )
            .timeout(timeout);

        if (resp.statusCode == 401 && intento == 0) {
          final renovado = await AuthService.instance.refrescar();
          if (renovado) continue;
        }
        return resp;
      } catch (_) {
        return null;
      }
    }
    return null;
  }

  // ------------------------------------------------------------------
  // Maletas electorales (trazabilidad QR)
  // ------------------------------------------------------------------

  /// Valida un payload QR firmado y devuelve la maleta con su siguiente paso.
  Future<Map<String, dynamic>?> validarQr(
    String payload, {
    double? latitud,
    double? longitud,
  }) async {
    final resp = await _post(
      '/maletas/validar',
      {
        'payload': payload,
        'latitud': ?latitud,
        'longitud': ?longitud,
      },
      const Duration(seconds: 10),
    );
    return _mapa(resp);
  }

  /// Detalle de una maleta por código (incluye bitácora de eventos).
  Future<Map<String, dynamic>?> obtenerMaleta(String codigo) async {
    final token = await AuthService.instance.tokenValido();
    try {
      final resp = await http
          .get(
            Uri.parse('$baseUrl/maletas/$codigo'),
            headers: {if (token != null) 'Authorization': 'Bearer $token'},
          )
          .timeout(const Duration(seconds: 10));
      return _mapa(resp);
    } catch (e) {
      return {'error': e.toString()};
    }
  }

  /// Registra entrega / recojo / verificación con acta fotográfica opcional.
  Future<Map<String, dynamic>?> registrarEventoMaleta(
    String codigo, {
    required String tipo,
    double? latitud,
    double? longitud,
    String? recintoCodigo,
    String? observaciones,
    String? fotoPath,
  }) async {
    final fields = <String, String>{
      'tipo': tipo,
      if (latitud != null) 'latitud': latitud.toString(),
      if (longitud != null) 'longitud': longitud.toString(),
      if (recintoCodigo != null && recintoCodigo.isNotEmpty)
        'recintoCodigo': recintoCodigo,
      if (observaciones != null && observaciones.trim().isNotEmpty)
        'observaciones': observaciones.trim(),
    };

    for (var intento = 0; intento < 2; intento++) {
      try {
        final token = await AuthService.instance.tokenValido();
        final req = http.MultipartRequest(
          'POST',
          Uri.parse('$baseUrl/maletas/$codigo/evento'),
        );
        if (token != null) req.headers['Authorization'] = 'Bearer $token';
        req.fields.addAll(fields);
        if (fotoPath != null) {
          req.files.add(await http.MultipartFile.fromPath('foto', fotoPath));
        }

        final streamed = await req.send().timeout(const Duration(seconds: 45));
        final resp = await http.Response.fromStream(streamed);

        if (resp.statusCode == 401 && intento == 0) {
          if (await AuthService.instance.refrescar()) continue;
        }
        return _mapa(resp);
      } catch (e) {
        return {'error': e.toString()};
      }
    }
    return null;
  }

  Map<String, dynamic>? _mapa(http.Response? resp) {
    if (resp == null) return null;
    try {
      final data = jsonDecode(resp.body);
      if (data is Map<String, dynamic>) return data;
      return {'statusCode': resp.statusCode, 'data': data};
    } catch (_) {
      return {
        'statusCode': resp.statusCode,
        'message': resp.body.isEmpty ? 'Sin respuesta del servidor' : resp.body,
      };
    }
  }
}
