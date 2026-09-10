import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../core/theme/app_theme.dart';
import '../../core/widgets/ui_kit.dart';
import '../../data/local/ruta_cache.dart';
import '../../data/models/recinto_model.dart';
import '../../data/models/ruta_model.dart';
import '../../data/models/ruta_optima_model.dart';
import '../providers/core_providers.dart';
import '../providers/routes_provider.dart';
import '../providers/ruta_provider.dart';

class RutaOptimaScreen extends ConsumerStatefulWidget {
  const RutaOptimaScreen({super.key});

  @override
  ConsumerState<RutaOptimaScreen> createState() => _RutaOptimaScreenState();
}

class _RutaOptimaScreenState extends ConsumerState<RutaOptimaScreen> {
  List<RutaOptimaModel>? _rutas;
  int _seleccionada = 0;
  bool _calculando = false;
  String? _rutaIdActual;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _restaurarDeCache());
  }

  Future<void> _restaurarDeCache() async {
    final ruta = ref.read(rutaActivaProvider).value;
    if (ruta == null || ruta.id == _rutaIdActual) return;
    _rutaIdActual = ruta.id;
    // Ruta pre-calculada guardada en el dispositivo (funciona OFFLINE).
    final guardadas = RutaCache.obtener(ruta.id);
    if (guardadas != null && guardadas.isNotEmpty && mounted) {
      setState(() {
        _rutas = guardadas;
        _seleccionada = 0;
      });
    }
  }

  RutaOptimaModel? get _rutaActual =>
      (_rutas == null || _rutas!.isEmpty) ? null : _rutas![_seleccionada];

  @override
  Widget build(BuildContext context) {
    final rutaAsync = ref.watch(rutaActivaProvider);
    final service = ref.read(routesServiceProvider);
    final optima = _rutaActual;

    return Scaffold(
      appBar: GradienteHeader(
        titulo: 'Ruta óptima',
        actions: [
          if (optima != null)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: Center(
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text(
                      '${service.formatearDistancia(optima.distanciaTotalMetros)} · ${service.formatearDuracion(optima.duracionTotal)}',
                      style: const TextStyle(color: Colors.white, fontSize: 12),
                    ),
                    Text(
                      optima.fuente == 'google'
                          ? 'Google Maps (carretera real)'
                          : optima.fuente == 'osrm'
                              ? 'Calles reales (OSRM gratuito)'
                              : 'Estimación sin conexión (línea recta)',
                      style: TextStyle(
                        color: optima.fuente == 'local' ? AppColors.advertencia : Colors.lightGreenAccent,
                        fontSize: 10,
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
      body: rutaAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Error al cargar la ruta: $e')),
        data: (ruta) {
          if (ruta == null || ruta.recintos.isEmpty) {
            return const Center(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text(
                  'No hay recintos asignados en su ruta activa. '
                  'Solicite al administrador que le asigne los recintos electorales.',
                  textAlign: TextAlign.center,
                ),
              ),
            );
          }
          return Column(
            children: [
              Expanded(flex: 3, child: optima == null ? _buildVacio(ruta) : _buildMapa(optima, _rutas!)),
              if (_rutas != null && _rutas!.length > 1) _buildSelectorRutas(),
              Expanded(flex: 2, child: _buildListaParadas(ruta)),
            ],
          );
        },
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _calculando ? null : _calcularRuta,
        icon: _calculando
            ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
            : const Icon(Icons.route_outlined),
        label: Text(_calculando ? 'Calculando...' : 'Calcular / Recalcular'),
      ),
    );
  }

  /// Selector de rutas alternativas (como "Cómo llegar" de Google Maps).
  Widget _buildSelectorRutas() {
    final service = ref.read(routesServiceProvider);
    return SizedBox(
      height: 56,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        itemCount: _rutas!.length,
        separatorBuilder: (_, __) => const SizedBox(width: 8),
        itemBuilder: (context, i) {
          final r = _rutas![i];
          final seleccionada = i == _seleccionada;
          return ChoiceChip(
            selected: seleccionada,
            onSelected: (_) => setState(() => _seleccionada = i),
            label: Text(
              i == 0
                  ? 'Recomendada · ${service.formatearDuracion(r.duracionTotal)} · ${service.formatearDistancia(r.distanciaTotalMetros)}'
                  : 'Alt. $i · ${service.formatearDuracion(r.duracionTotal)} · ${service.formatearDistancia(r.distanciaTotalMetros)}',
              style: const TextStyle(fontSize: 11),
            ),
            selectedColor: AppColors.acento.withValues(alpha: 0.25),
          );
        },
      ),
    );
  }

  Widget _buildVacio(RutaModel ruta) {
    return Center(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          const Icon(Icons.route, size: 64, color: Colors.grey),
          const SizedBox(height: 12),
          Text(
            '${ruta.recintos.length} recintos asignados.\n'
            'Presione "Calcular / Recalcular" para obtener la ruta óptima\n'
            'que los visita en orden de menor distancia.',
            textAlign: TextAlign.center,
            style: const TextStyle(color: Colors.grey),
          ),
        ],
      ),
    );
  }

  Widget _buildMapa(RutaOptimaModel optima, List<RutaOptimaModel> todas) {
    final markers = optima.puntos.asMap().entries.map((e) {
      final i = e.key;
      final p = e.value;
      return Marker(
        markerId: MarkerId('opt_${i}_${p.recintoId}'),
        position: LatLng(p.lat, p.lng),
        infoWindow: InfoWindow(title: '${i + 1}. ${p.nombre}'),
        icon: i == 0
            ? BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueAzure)
            : BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueOrange),
      );
    }).toSet();

    final service = ref.read(routesServiceProvider);
    final setPolylines = <Polyline>{};
    // Alternativas no seleccionadas: gris punteado.
    for (int i = 0; i < todas.length; i++) {
      if (i == _seleccionada) continue;
      setPolylines.addAll(
        service.polilineaAlternativa(todas[i].polylines, polylineId: 'alt_$i'),
      );
    }
    // Ruta seleccionada: azul sólido.
    final principal = service.polilineasDesdeCoordenadas(optima.polylines, polylineId: 'ruta_optima');
    setPolylines.addAll(principal.isEmpty
        ? {
            Polyline(
              polylineId: const PolylineId('ruta_optima_recta'),
              points: optima.puntos.map((p) => LatLng(p.lat, p.lng)).toList(),
              color: AppColors.acento,
              width: 5,
              jointType: JointType.round,
            ),
          }
        : principal);

    return GoogleMap(
      initialCameraPosition: CameraPosition(
        target: LatLng(optima.puntos.first.lat, optima.puntos.first.lng),
        zoom: 12,
      ),
      markers: markers,
      polylines: setPolylines,
      myLocationEnabled: true,
      myLocationButtonEnabled: true,
    );
  }

  Widget _buildListaParadas(RutaModel ruta) {
    final optima = _rutaActual;
    return SingleChildScrollView(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            optima == null
                ? 'Recintos pendientes (${ruta.recintos.where((r) => !r.completado).length}):'
                : 'Orden de visita (${optima.puntos.length - 1} paradas):',
            style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 8),
          if (optima != null)
            ...optima.puntos.asMap().entries.map((e) {
              final i = e.key;
              final p = e.value;
              final esOrigen = i == 0;
              final completado = ruta.recintos.any((r) => r.recintoId == p.recintoId && r.completado);
              return ListTile(
                dense: true,
                leading: esOrigen
                    ? const Icon(Icons.my_location, color: AppColors.acento)
                    : CircleAvatar(
                        radius: 14,
                        backgroundColor: completado ? AppColors.enRuta : AppColors.acento,
                        child: Text('$i', style: const TextStyle(fontSize: 11, color: Colors.white)),
                      ),
                title: Text(p.nombre, style: const TextStyle(fontSize: 13)),
                subtitle: Text(
                  esOrigen ? 'Punto de partida (posición actual)' : (completado ? '✓ Entregado' : 'Pendiente'),
                  style: TextStyle(
                    fontSize: 11,
                    color: completado ? AppColors.enRuta : Colors.grey,
                  ),
                ),
              );
            })
          else
            ...ruta.recintos
                .where((r) => !r.completado)
                .map((r) => ListTile(
                      dense: true,
                      leading: const Icon(Icons.radio_button_unchecked, color: Colors.grey),
                      title: Text(r.nombre, style: const TextStyle(fontSize: 13)),
                    )),
        ],
      ),
    );
  }

  Future<void> _calcularRuta() async {
    setState(() => _calculando = true);

    final ruta = ref.read(rutaActivaProvider).value;
    if (ruta == null) {
      setState(() => _calculando = false);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('No hay una ruta activa con recintos asignados.')),
        );
      }
      return;
    }

    // Solo recintos pendientes: la ruta se recalcula con lo que falta.
    final pendientes = ruta.recintos.where((r) => !r.completado).map((r) {
      return RecintoModel(
        id: r.recintoId,
        nombre: r.nombre,
        municipio: ruta.municipio,
        lat: r.lat,
        lng: r.lng,
      );
    }).toList();

    if (pendientes.isEmpty) {
      setState(() => _calculando = false);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Todos los recintos ya fueron entregados. ¡Ruta completada!')),
        );
      }
      return;
    }

    // Origen: última posición GPS real del vehículo.
    LatLng origen = const LatLng(-17.3895, -66.1568); // fallback centro Cochabamba
    try {
      final pos = await ref.read(locationServiceProvider).obtenerUltimaPosicion();
      if (pos != null) origen = LatLng(pos.latitude, pos.longitude);
    } catch (_) {}

    final calculadas = await ref.read(rutaOptimaControllerProvider).calcular(
          origen: origen,
          recintos: pendientes,
        );

    if (calculadas != null && calculadas.isNotEmpty) {
      // Cache offline: guarda recomendada + alternativas en el dispositivo
      // para poder usar la ruta de calles aunque se vaya la señal.
      await RutaCache.guardar(ruta.id, calculadas);
    }

    if (mounted) {
      setState(() {
        _rutas = calculadas;
        _seleccionada = 0;
        _calculando = false;
      });
      if (calculadas == null) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('No se pudo calcular la ruta. Intente nuevamente.')),
        );
      }
    }
  }
}
