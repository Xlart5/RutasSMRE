import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';
import 'package:http/http.dart' as http;

import '../core/theme/app_theme.dart';
import '../data/models/recinto_model.dart';
import '../data/models/ruta_optima_model.dart';

/// Servicio de rutas.
///
/// Cadena de cálculo (de mejor a peor precisión):
///   1. Google Directions API con `optimizeWaypoints: true` (facturación
///      activa en el proyecto): orden óptimo real + polilínea por
///      carretera. Es el motor PRINCIPAL.
///   2. OSRM público (gratuito, sin API key ni facturación): respaldo con
///      orden vecino-más-cercano + polilínea por carretera, cero costo.
///   3. Heurística local (línea recta entre paradas): solo como último
///      recurso sin conexión.
class RoutesService {
  final String? apiKey;
  RoutesService({this.apiKey});

  bool get _puedeUsarGoogle => apiKey != null && apiKey!.isNotEmpty;

  /// Calcula la ruta óptima visitando todos los recintos,
  /// empezando por el más cercano al punto de origen.
  /// Devuelve una lista de rutas: la primera es la recomendada por Google
  /// y las siguientes son alternativas (como "Cómo llegar" de Google Maps).
  Future<List<RutaOptimaModel>> calcularRutaOptima({
    required LatLng origen,
    required List<RecintoModel> recintos,
  }) async {
    if (recintos.isEmpty) {
      return [
        RutaOptimaModel(
          id: DateTime.now().millisecondsSinceEpoch.toString(),
          puntos: [PuntoRuta(recintoId: '__ORIGEN__', nombre: 'Punto de partida', lat: origen.latitude, lng: origen.longitude)],
          ordenOptimo: [],
          distanciaTotalMetros: 0,
          duracionTotal: Duration.zero,
          fuente: 'local',
        ),
      ];
    }

    // Motor principal: Google (orden óptimo real, facturación activa).
    if (_puedeUsarGoogle) {
      try {
        final google = await _calcularConDirectionsWaypoints(origen, recintos);
        if (google.isNotEmpty) return google;
      } catch (e) {
        debugPrint('SMRE Directions falló, probando OSRM: $e');
      }
    }
    // Respaldo gratuito: OSRM (cero costo, sin key).
    try {
      final osrm = await _calcularConOSRM(origen, recintos);
      if (osrm.isNotEmpty) return osrm;
    } catch (e) {
      debugPrint('SMRE OSRM falló, usando estimación local: $e');
    }
    return [_calcularLocal(origen, recintos)];
  }

  /// Recalcula la ruta en tiempo real desde la posición actual del vehículo
  /// hacia los recintos pendientes (los ya completados se excluyen).
  /// Llamar cuando cambie la posición significativamente o se complete un recinto.
  Future<List<RutaOptimaModel>> recalcularDesde({
    required LatLng posicionActual,
    required List<RecintoModel> recintosPendientes,
  }) {
    return calcularRutaOptima(origen: posicionActual, recintos: recintosPendientes);
  }

  // ---------------------------------------------------------------------------
  // Google Directions API: origen -> waypoints optimizados -> último recinto
  // ---------------------------------------------------------------------------

  Future<List<RutaOptimaModel>> _calcularConDirectionsWaypoints(
    LatLng origen,
    List<RecintoModel> recintos,
  ) async {
    // Para una ruta abierta (del CDL visitando todos los recintos), el
    // destino natural es el recinto MÁS LEJANO al origen; Google optimiza
    // el resto de paradas con optimize:true. Resultado: la visita empieza
    // por el recinto más cercano y va avanzando de forma óptima.
    final destino = _masLejano(origen, recintos)!;

    // waypoints = todos los recintos menos el destino.
    final waypointList = recintos
        .asMap()
        .entries
        .where((e) => e.value.id != destino.id)
        .map((e) => '${e.value.lat},${e.value.lng}')
        .join('|');

    final url = Uri.parse(
      'https://maps.googleapis.com/maps/api/directions/json'
      '?origin=${origen.latitude},${origen.longitude}'
      '&destination=${destino.lat},${destino.lng}'
      '${waypointList.isNotEmpty ? '&waypoints=optimize:true|$waypointList' : ''}'
      '&mode=driving&region=bo&alternatives=true&key=$apiKey',
    );

    final resp = await http.get(url).timeout(const Duration(seconds: 12));
    final body = jsonDecode(resp.body) as Map<String, dynamic>;
    final status = body['status'] as String? ?? '';
    final routes = (body['routes'] as List?) ?? [];
    if (status != 'OK' || routes.isEmpty) {
      final msg = body['error_message'] as String? ?? 'sin detalle';
      throw Exception('Directions error: $status — $msg');
    }

    final resultado = <RutaOptimaModel>[];
    for (final raw in routes) {
      final route = raw as Map<String, dynamic>;
      final legs = (route['legs'] as List).cast<Map<String, dynamic>>();
      final waypointOrder = (route['waypoint_order'] as List).cast<int>();

      double distanciaTotal = 0;
      int segundosTotal = 0;
      for (final leg in legs) {
        distanciaTotal += (leg['distance']['value'] as num).toDouble();
        segundosTotal += (leg['duration']['value'] as num).toInt();
      }

      // Polilínea completa de la ruta por carretera (recomendación de Google:
      // usar overview_polyline y decodificarla una sola vez).
      final puntosPoly = _decodePolyline(route['overview_polyline']['points'] as String);

      // Orden óptimo que Google devolvió para los waypoints (todos menos
      // el destino fijo) + el destino al final. waypoint_order apunta a la
      // lista de waypoints, así que se mapea al índice original.
      final destinoIdx = recintos.indexWhere((r) => r.id == destino.id);
      final origIndices = <int>[
        for (int i = 0; i < recintos.length; i++)
          if (i != destinoIdx) i,
      ];
      final orden = [
        ...waypointOrder.map((wi) => origIndices[wi]),
        destinoIdx,
      ];

      final puntos = <PuntoRuta>[
        PuntoRuta(
          recintoId: '__ORIGEN__',
          nombre: 'Punto de partida',
          lat: origen.latitude,
          lng: origen.longitude,
        ),
        ...orden.map((i) => PuntoRuta(
              recintoId: recintos[i].id,
              nombre: recintos[i].nombre,
              lat: recintos[i].lat,
              lng: recintos[i].lng,
            )),
      ];

      resultado.add(RutaOptimaModel(
        id: DateTime.now().millisecondsSinceEpoch.toString() + '_${resultado.length}',
        puntos: puntos,
        ordenOptimo: orden,
        distanciaTotalMetros: distanciaTotal,
        duracionTotal: Duration(seconds: segundosTotal),
        polylines: puntosPoly,
        fuente: 'google',
      ));
    }
    return resultado;
  }

  // ---------------------------------------------------------------------------
  // Fallback gratuito (online sin facturación): OSRM público por carretera
  // ---------------------------------------------------------------------------

  /// Calcula la ruta por calles usando el servidor público de OSRM
  /// (gratuito, sin API key). El orden de visita se resuelve localmente
  /// con vecino-más-cercano y OSRM devuelve la geometría por carretera
  /// (con hasta 2 alternativas cuando la red vial lo permite).
  Future<List<RutaOptimaModel>> _calcularConOSRM(
    LatLng origen,
    List<RecintoModel> recintos,
  ) async {
    final n = recintos.length;
    final destinos = recintos.map((r) => LatLng(r.lat, r.lng)).toList();
    final distanciasOrigen =
        List<double>.generate(n, (i) => _haversine(origen, destinos[i]));
    final matriz = List.generate(n, (_) => List<double>.filled(n, 0.0));
    for (int i = 0; i < n; i++) {
      for (int j = i + 1; j < n; j++) {
        final d = _haversine(destinos[i], destinos[j]);
        matriz[i][j] = d;
        matriz[j][i] = d;
      }
    }
    final orden = _nearestNeighbor(
        distanciasOrigen: distanciasOrigen, distanciasMatriz: matriz);

    // Coordenadas en formato OSRM: lng,lat;lng,lat... (origen + paradas).
    final coords = [
      '${origen.longitude},${origen.latitude}',
      for (final idx in orden) '${destinos[idx].longitude},${destinos[idx].latitude}',
    ].join(';');

    final url = Uri.parse(
      'https://router.project-osrm.org/route/v1/driving/$coords'
      '?overview=full&geometries=polyline&alternatives=true&steps=false',
    );
    final resp = await http.get(url).timeout(const Duration(seconds: 12));
    final body = jsonDecode(resp.body) as Map<String, dynamic>;
    if ((body['code'] as String?) != 'Ok') {
      throw Exception('OSRM error: ${body['code']}');
    }
    final routes = (body['routes'] as List?) ?? [];
    if (routes.isEmpty) throw Exception('OSRM sin rutas');

    final puntos = <PuntoRuta>[
      PuntoRuta(
          recintoId: '__ORIGEN__',
          nombre: 'Punto de partida',
          lat: origen.latitude,
          lng: origen.longitude),
      ...orden.map((i) => PuntoRuta(
            recintoId: recintos[i].id,
            nombre: recintos[i].nombre,
            lat: recintos[i].lat,
            lng: recintos[i].lng,
          )),
    ];

    final resultado = <RutaOptimaModel>[];
    for (final raw in routes) {
      final route = raw as Map<String, dynamic>;
      final geometria = route['geometry'] as String? ?? '';
      if (geometria.isEmpty) continue;
      resultado.add(RutaOptimaModel(
        id: '${DateTime.now().millisecondsSinceEpoch}_osrm_${resultado.length}',
        puntos: puntos,
        ordenOptimo: orden,
        distanciaTotalMetros: (route['distance'] as num).toDouble(),
        duracionTotal:
            Duration(seconds: (route['duration'] as num).toInt()),
        polylines: _decodePolyline(geometria),
        fuente: 'osrm',
      ));
    }
    if (resultado.isEmpty) throw Exception('OSRM sin geometría');
    return resultado;
  }

  // ---------------------------------------------------------------------------
  // Fallback local (offline): vecino más cercano + polilínea estimada
  // ---------------------------------------------------------------------------

  RutaOptimaModel _calcularLocal(LatLng origen, List<RecintoModel> recintos) {
    final n = recintos.length;
    final destinos = recintos.map((r) => LatLng(r.lat, r.lng)).toList();

    final distanciasOrigen = List<double>.generate(n, (i) => _haversine(origen, destinos[i]));
    final matriz = List.generate(n, (_) => List<double>.filled(n, 0.0));
    for (int i = 0; i < n; i++) {
      for (int j = i + 1; j < n; j++) {
        final d = _haversine(destinos[i], destinos[j]);
        matriz[i][j] = d;
        matriz[j][i] = d;
      }
    }

    final orden = _nearestNeighbor(distanciasOrigen: distanciasOrigen, distanciasMatriz: matriz);

    double distanciaTotal = distanciasOrigen.isEmpty ? 0 : distanciasOrigen[orden.first];
    for (int i = 0; i < orden.length - 1; i++) {
      distanciaTotal += matriz[orden[i]][orden[i + 1]];
    }
    const velocidadMs = 40 * 1000 / 3600;
    final duracionTotal = Duration(seconds: (distanciaTotal / velocidadMs).round());

    final polylines = <double>[
      origen.latitude,
      origen.longitude,
      for (final idx in orden) ...[destinos[idx].latitude, destinos[idx].longitude],
    ];

    final puntos = <PuntoRuta>[
      PuntoRuta(recintoId: '__ORIGEN__', nombre: 'Punto de partida', lat: origen.latitude, lng: origen.longitude),
      ...orden.map((i) => PuntoRuta(
            recintoId: recintos[i].id,
            nombre: recintos[i].nombre,
            lat: recintos[i].lat,
            lng: recintos[i].lng,
          )),
    ];

    return RutaOptimaModel(
      id: DateTime.now().millisecondsSinceEpoch.toString(),
      puntos: puntos,
      ordenOptimo: orden,
      distanciaTotalMetros: distanciaTotal,
      duracionTotal: duracionTotal,
      polylines: polylines,
      fuente: 'local',
    );
  }

  List<int> _nearestNeighbor({required List<double> distanciasOrigen, required List<List<double>> distanciasMatriz}) {
    final n = distanciasOrigen.length;
    if (n == 0) return [];
    final visitados = <int>{};
    final orden = <int>[];
    int actual = 0;
    double minDist = double.infinity;
    for (int i = 0; i < n; i++) {
      if (distanciasOrigen[i] < minDist) {
        minDist = distanciasOrigen[i];
        actual = i;
      }
    }
    visitados.add(actual);
    orden.add(actual);
    while (visitados.length < n) {
      int siguiente = -1;
      double minD = double.infinity;
      for (int j = 0; j < n; j++) {
        if (!visitados.contains(j) && distanciasMatriz[actual][j] < minD) {
          minD = distanciasMatriz[actual][j];
          siguiente = j;
        }
      }
      if (siguiente == -1) break;
      visitados.add(siguiente);
      orden.add(siguiente);
      actual = siguiente;
    }
    return orden;
  }

  double _haversine(LatLng p1, LatLng p2) {
    const r = 6371000.0;
    final dLat = _toRad(p2.latitude - p1.latitude);
    final dLng = _toRad(p2.longitude - p1.longitude);
    final a = math.sin(dLat / 2) * math.sin(dLat / 2) +
        math.cos(_toRad(p1.latitude)) * math.cos(_toRad(p2.latitude)) * math.sin(dLng / 2) * math.sin(dLng / 2);
    final c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a));
    return r * c;
  }

  /// Recinto más lejano (por distancia directa) al origen: se usa como
  /// destino fijo para que Google optimice todas las demás paradas.
  RecintoModel? _masLejano(LatLng origen, List<RecintoModel> recintos) {
    RecintoModel? masLejano;
    double maxDist = -1;
    for (final r in recintos) {
      final d = _haversine(origen, LatLng(r.lat, r.lng));
      if (d > maxDist) {
        maxDist = d;
        masLejano = r;
      }
    }
    return masLejano;
  }

  double _toRad(double deg) => deg * math.pi / 180;

  List<double> _decodePolyline(String encoded) {
    final poly = <double>[];
    int index = 0, lat = 0, lng = 0;
    while (index < encoded.length) {
      int b, shift = 0, result = 0;
      do {
        b = encoded.codeUnitAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      final dlat = ((result & 1) != 0 ? ~(result >> 1) : (result >> 1));
      lat += dlat;
      shift = 0;
      result = 0;
      do {
        b = encoded.codeUnitAt(index++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      final dlng = ((result & 1) != 0 ? ~(result >> 1) : (result >> 1));
      lng += dlng;
      poly.addAll([lat / 1E5, lng / 1E5]);
    }
    return poly;
  }

  /// Polilínea de la ruta sugerida por Google/local (color acento).
  Set<Polyline> polilineasDesdeCoordenadas(List<double> plano, {String? polylineId}) {
    final puntos = _latLngDesdePlano(plano);
    if (puntos.isEmpty) return {};
    return {
      Polyline(
        polylineId: PolylineId(polylineId ?? 'ruta_optima'),
        points: puntos,
        color: AppColors.acento,
        width: 6,
        jointType: JointType.round,
        geodesic: true,
      ),
    };
  }

  /// Polilínea del recorrido real registrada por GPS (color verde).
  Set<Polyline> polilineaRecorridoReal(List<double> plano) {
    final puntos = _latLngDesdePlano(plano);
    if (puntos.isEmpty) return {};
    return {
      Polyline(
        polylineId: const PolylineId('recorrido_real'),
        points: puntos,
        color: AppColors.enRuta,
        width: 4,
        jointType: JointType.round,
        geodesic: true,
        startCap: Cap.roundCap,
        endCap: Cap.roundCap,
      ),
    };
  }

  /// Polilínea de una ruta alternativa (gris punteado, como Google Maps).
  Set<Polyline> polilineaAlternativa(List<double> plano, {required String polylineId}) {
    final puntos = _latLngDesdePlano(plano);
    if (puntos.isEmpty) return {};
    return {
      Polyline(
        polylineId: PolylineId(polylineId),
        points: puntos,
        color: AppColors.grisRuta,
        width: 3,
        jointType: JointType.round,
        geodesic: true,
        patterns: [PatternItem.dash(12), PatternItem.gap(8)],
      ),
    };
  }

  List<LatLng> _latLngDesdePlano(List<double> plano) {
    final out = <LatLng>[];
    for (int i = 0; i + 1 < plano.length; i += 2) {
      out.add(LatLng(plano[i], plano[i + 1]));
    }
    return out;
  }

  String formatearDistancia(double metros) {
    if (metros < 1000) return '${metros.toStringAsFixed(0)} m';
    return '${(metros / 1000).toStringAsFixed(1)} km';
  }

  String formatearDuracion(Duration d) {
    final horas = d.inHours;
    final minutos = d.inMinutes.remainder(60);
    if (horas > 0) return '${horas}h ${minutos}min';
    return '$minutos min';
  }
}
