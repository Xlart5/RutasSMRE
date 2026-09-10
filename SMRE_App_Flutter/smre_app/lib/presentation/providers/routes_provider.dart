import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../data/models/recinto_model.dart';
import '../../data/models/ruta_optima_model.dart';
import 'core_providers.dart';

class RutaOptimaController {
  final Ref ref;
  RutaOptimaController(this.ref);

  /// Devuelve la lista de rutas (la primera es la recomendada).
  Future<List<RutaOptimaModel>?> calcular({
    required LatLng origen,
    required List<RecintoModel> recintos,
  }) async {
    final service = ref.read(routesServiceProvider);
    try {
      final rutas = await service.calcularRutaOptima(
        origen: origen,
        recintos: recintos,
      );
      return rutas;
    } catch (e) {
      return null;
    }
  }
}

final rutaOptimaControllerProvider =
    Provider<RutaOptimaController>((ref) => RutaOptimaController(ref));
