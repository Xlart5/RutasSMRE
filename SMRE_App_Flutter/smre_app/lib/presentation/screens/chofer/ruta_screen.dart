import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/ui_kit.dart';
import '../../../data/local/ruta_cache.dart';
import '../../../data/models/recinto_model.dart';
import '../../../data/models/ruta_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/core_providers.dart';
import '../../providers/routes_provider.dart';
import '../../providers/ruta_provider.dart';
import '../../widgets/conexion_chip.dart';

class RutaScreen extends ConsumerStatefulWidget {
  const RutaScreen({super.key});

  @override
  ConsumerState<RutaScreen> createState() => _RutaScreenState();
}

class _RutaScreenState extends ConsumerState<RutaScreen> {
  bool _siguiendoRuta = false;
  bool _recalculando = false;
  int? _ultimoCompletados;

  /// Recalcula y descarga la ruta óptima (para uso offline) cada vez que
  /// el progreso cambia, siempre que haya conexión. Si no hay señal, usa
  /// la última ruta guardada en el dispositivo.
  Future<void> _autoRecalcular(int completados, RutaModel ruta) async {
    if (_recalculando || completados == _ultimoCompletados) return;
    _ultimoCompletados = completados;
    try {
      final enLinea = ref.read(connectivityServiceProvider).enLinea;
      if (!enLinea) return; // sin señal: usar la ruta guardada.

      final pos = await ref.read(locationServiceProvider).obtenerUltimaPosicion();
      final origen = pos != null
          ? LatLng(pos.latitude, pos.longitude)
          : const LatLng(-17.3895, -66.1568);

      final pendientes = ruta.recintos.where((r) => !r.completado).map((r) {
        return RecintoModel(
          id: r.recintoId,
          nombre: r.nombre,
          municipio: ruta.municipio,
          lat: r.lat,
          lng: r.lng,
        );
      }).toList();
      if (pendientes.isEmpty) return;

      _recalculando = true;
      final rutas = await ref.read(rutaOptimaControllerProvider).calcular(
            origen: origen,
            recintos: pendientes,
          );
      if (rutas != null && rutas.isNotEmpty) {
        await RutaCache.guardar(ruta.id, rutas);
        if (mounted) setState(() {});
      }
    } catch (_) {
    } finally {
      _recalculando = false;
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final ruta = ref.read(rutaActivaProvider).value;
      if (ruta != null) {
        _ultimoCompletados = ruta.recintosCompletados;
        _autoRecalcular(ruta.recintosCompletados, ruta);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final rutaAsync = ref.watch(rutaActivaProvider);
    final perfilAsync = ref.watch(perfilUsuarioProvider);

    return Scaffold(
      appBar: GradienteHeader(
        titulo: 'Mi ruta',
        actions: [
          const ConexionChip(),
          const SizedBox(width: 8),
          IconButton(
            icon: const Icon(Icons.route_outlined),
            tooltip: 'Ruta óptima',
            onPressed: () => context.push('/ruta-optima'),
          ),
          IconButton(
            icon: const Icon(Icons.history),
            onPressed: () => context.push('/chofer/historial'),
          ),
          IconButton(
            icon: const Icon(Icons.logout),
            onPressed: () => ref.read(authRepositoryProvider).logout(),
          ),
        ],
      ),
      body: Container(
        decoration: const BoxDecoration(gradient: AppColors.gradienteFondo),
        child: rutaAsync.when(
          data: (ruta) {
            if (ruta == null) {
              return _PantallaEspera(nombre: perfilAsync.value?.nombre ?? 'Chofer');
            }
            return _buildRuta(context, ruta, perfilAsync.value?.uid);
          },
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => Center(child: Text('Error al cargar la ruta: $e')),
        ),
      ),
    );
  }

  Widget _buildRuta(BuildContext context, RutaModel ruta, String? choferId) {
    final markers = ruta.recintos
        .map((r) => Marker(
              markerId: MarkerId(r.recintoId),
              position: LatLng(r.lat, r.lng),
              infoWindow: InfoWindow(title: r.nombre),
              icon: r.completado
                  ? BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueGreen)
                  : BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueOrange),
            ))
        .toSet();

    // Polylines: recorrido real (GPS) + ruta óptima sugerida (si está calculada).
    final service = ref.read(routesServiceProvider);

    final puntosGps = ref.watch(recorridoRealProvider(ruta.id)).value ?? const [];
    final planoRecorrido = <double>[
      for (final p in puntosGps) ...[
        (p['lat'] as num).toDouble(),
        (p['lng'] as num).toDouble(),
      ],
    ];
    final polylines = service.polilineaRecorridoReal(planoRecorrido);

    // Ruta óptima descargada (GPS o Google). Si no hay señál, se usa la
    // última guardada en el dispositivo (offline).
    final optimas = RutaCache.obtener(ruta.id);
    final optima = optimas != null && optimas.isNotEmpty ? optimas.first : null;
    if (optima != null) {
      polylines.addAll(service.polilineasDesdeCoordenadas(optima.polylines, polylineId: 'ruta_optima_${ruta.id}'));
    }

    // Recalcular automáticamente al cambiar el progreso de la ruta.
    _autoRecalcular(ruta.recintosCompletados, ruta);

    final centro = ruta.recintos.isNotEmpty
        ? LatLng(ruta.recintos.first.lat, ruta.recintos.first.lng)
        : const LatLng(-17.3895, -66.1568);
    final progreso = ruta.recintos.isEmpty ? 0.0 : ruta.recintosCompletados / ruta.recintos.length;

    return Column(
      children: [
        Expanded(
          flex: 3,
          child: ClipRRect(
            borderRadius: const BorderRadius.vertical(bottom: Radius.circular(18)),
            child: GoogleMap(
              initialCameraPosition: CameraPosition(target: centro, zoom: 12),
              markers: markers,
              polylines: polylines,
              myLocationEnabled: true,
              myLocationButtonEnabled: true,
            ),
          ),
        ),
        if (optima != null)
          EntradaAnimada(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
              child: Tarjeta3D(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                child: Row(
                  children: [
                    const Icon(Icons.route_rounded, size: 18, color: AppColors.acento),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Ruta óptima: ${service.formatearDistancia(optima.distanciaTotalMetros)} · '
                        '${service.formatearDuracion(optima.duracionTotal)} · '
                        '${optima.fuente == 'google' ? 'Google Maps' : optima.fuente == 'osrm' ? 'Calles (OSRM)' : 'estimación local'}',
                        style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: AppColors.primario),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        Expanded(
          flex: 2,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        '${ruta.municipio} · ${ruta.tipo == TipoRuta.ida ? "Ida" : "Retorno"}',
                        style: Theme.of(context).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w900),
                      ),
                    ),
                    BadgeNumero(
                      numero: ruta.recintosCompletados,
                      color: AppColors.enRuta,
                    ),
                    Text(' / ${ruta.recintos.length}',
                        style: const TextStyle(fontWeight: FontWeight.w800)),
                  ],
                ),
                const SizedBox(height: 8),
                ClipRRect(
                  borderRadius: BorderRadius.circular(8),
                  child: TweenAnimationBuilder<double>(
                    tween: Tween(begin: 0, end: progreso),
                    duration: const Duration(milliseconds: 600),
                    curve: Curves.easeOutCubic,
                    builder: (context, v, _) => LinearProgressIndicator(
                      value: v,
                      minHeight: 8,
                      backgroundColor: Colors.grey.shade200,
                      valueColor: const AlwaysStoppedAnimation(AppColors.enRuta),
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                Expanded(
                  child: ListView.separated(
                    itemCount: ruta.recintos.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 6),
                    itemBuilder: (context, i) {
                      final r = ruta.recintos[i];
                      return Tarjeta3D(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                        gradiente: r.completado
                            ? LinearGradient(colors: [
                                AppColors.enRuta.withValues(alpha: 0.10),
                                Colors.white,
                              ])
                            : null,
                        child: Row(
                          children: [
                            BadgeNumero(
                              numero: i + 1,
                              color: r.completado ? AppColors.enRuta : AppColors.acento,
                              tamano: 28,
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                r.nombre,
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w700,
                                  decoration: r.completado ? TextDecoration.lineThrough : null,
                                  color: r.completado ? Colors.grey : const Color(0xFF1A2440),
                                ),
                              ),
                            ),
                            Icon(
                              r.completado ? Icons.check_circle_rounded : Icons.radio_button_unchecked,
                              color: r.completado ? AppColors.enRuta : Colors.grey,
                              size: 20,
                            ),
                          ],
                        ),
                      );
                    },
                  ),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: BotonGradiente(
                        texto: _siguiendoRuta ? 'Pausar GPS' : 'Iniciar GPS',
                        icono: _siguiendoRuta ? Icons.pause_circle : Icons.play_circle,
                        onPressed: () => _toggleSeguimiento(ruta),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _BotonSecundario(
                        texto: 'Escanear maleta',
                        icono: Icons.qr_code_scanner,
                        onPressed: () => context.push('/chofer/escaneo'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Future<void> _toggleSeguimiento(RutaModel ruta) async {
    final locationService = ref.read(locationServiceProvider);
    if (_siguiendoRuta) {
      await locationService.detenerSeguimiento();
      setState(() => _siguiendoRuta = false);
      return;
    }

    final permisosOk = await locationService.solicitarPermisos();
    if (!permisosOk) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Se necesita permiso de ubicación (en segundo plano) para registrar la ruta.'),
          ),
        );
      }
      return;
    }

    await locationService.iniciarSeguimiento(ruta.id);
    if (ruta.estado == EstadoRuta.asignada) {
      await ref.read(rutaRepositoryProvider).cambiarEstado(ruta.id, EstadoRuta.enTransito);
    }
    setState(() => _siguiendoRuta = true);
  }
}

/// Pantalla de espera para choferes recién registrados: aún no tienen ruta.
class _PantallaEspera extends StatelessWidget {
  final String nombre;
  const _PantallaEspera({required this.nombre});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Pulsador(
              child: Container(
                padding: const EdgeInsets.all(26),
                decoration: BoxDecoration(
                  gradient: AppColors.gradientePrimario,
                  shape: BoxShape.circle,
                  boxShadow: AppColors.sombra3D(blur: 24, offset: const Offset(0, 10)),
                ),
                child: const Icon(Icons.route_rounded, size: 52, color: Colors.white),
              ),
            ),
            const SizedBox(height: 26),
            Text(
              '¡Bienvenido, $nombre!',
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900),
            ),
            const SizedBox(height: 10),
            Text(
              'Espere hasta que el administrador del CDL\nle asigne su ruta electoral.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 15, color: Colors.grey.shade700, height: 1.5),
            ),
            const SizedBox(height: 18),
            const AnilloEscaneo(),
            const SizedBox(height: 10),
            Text(
              'Esta pantalla se actualizará automáticamente\nen cuanto tenga una ruta activa.',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12, color: Colors.grey.shade500),
            ),
          ],
        ),
      ),
    );
  }
}

/// Botón secundario con borde, icono y sombra sutil.
class _BotonSecundario extends StatelessWidget {
  final String texto;
  final IconData icono;
  final VoidCallback onPressed;
  const _BotonSecundario({required this.texto, required this.icono, required this.onPressed});

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.white,
      borderRadius: BorderRadius.circular(14),
      elevation: 2,
      shadowColor: AppColors.primario.withValues(alpha: 0.3),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onPressed,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 13, horizontal: 8),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icono, size: 19, color: AppColors.primario),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  texto,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 12.5,
                    color: AppColors.primario,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
