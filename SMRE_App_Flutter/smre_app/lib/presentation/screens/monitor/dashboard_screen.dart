import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/icono_auto_marker.dart';
import '../../../core/widgets/ui_kit.dart';
import '../../../data/models/ruta_model.dart';
import '../../providers/core_providers.dart';
import '../../providers/ruta_provider.dart';
import '../../widgets/app_shell.dart';

/// Panel de monitoreo en tiempo real: mapa con todos los buses activos,
/// el recorrido que siguió cada uno (color propio) y, al seleccionar uno,
/// el detalle de sus tramos y paradas sobre el mapa.
class DashboardScreen extends ConsumerStatefulWidget {
  const DashboardScreen({super.key});

  @override
  ConsumerState<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends ConsumerState<DashboardScreen> {
  String? _filtroMunicipio;
  String? _rutaSeleccionada;
  GoogleMapController? _mapController;
  Map<int, BitmapDescriptor>? _iconosAutos;
  BitmapDescriptor? _iconoCDL;

  @override
  void initState() {
    super.initState();
    _prepararIconos();
  }

  /// Precarga los íconos de auto para toda la paleta de la flota + el del CDL.
  Future<void> _prepararIconos() async {
    final mapa = <int, BitmapDescriptor>{};
    for (int i = 0; i < ColoresFlota.colores.length; i++) {
      mapa[i] = await IconoAutoMarker.obtener(ColoresFlota.colores[i]);
    }
    final cdl = await IconoAutoMarker.crearConGlyph(
      AppColors.primario,
      Icons.warehouse_rounded,
      tamano: 66,
      tamanoFuente: 30,
    );
    if (mounted) {
      setState(() {
        _iconosAutos = mapa;
        _iconoCDL = cdl;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final rutasAsync = ref.watch(rutasActivasProvider(_filtroMunicipio));
    final ancho = MediaQuery.of(context).size.width;
    final panelLateral = ancho >= 750;

    return AppShell(
      titulo: 'Mapa en tiempo real',
      seleccion: 0,
      body: rutasAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Error al cargar buses: $e')),
        data: (rutas) {
          final rutasOrdenadas = [...rutas]..sort((a, b) => a.choferId.compareTo(b.choferId));

          final cuerpo = Stack(
            children: [
              _buildMapa(rutasOrdenadas),
              if (!panelLateral)
                Positioned(
                  right: 16,
                  bottom: 24,
                  child: FloatingActionButton.extended(
                    heroTag: 'lista_buses',
                    onPressed: () => _mostrarListaMovil(rutasOrdenadas),
                    icon: const Icon(Icons.directions_bus_outlined),
                    label: Text('${rutasOrdenadas.length} buses'),
                  ),
                ),
            ],
          );

          if (!panelLateral) return cuerpo;

          return Row(
            children: [
              Expanded(child: cuerpo),
              SizedBox(
                width: 350,
                child: _PanelBuses(
                  rutas: rutasOrdenadas,
                  seleccionada: _rutaSeleccionada,
                  filtro: _filtroMunicipio,
                  onFiltroChanged: (v) => setState(() {
                    _filtroMunicipio = v;
                    _rutaSeleccionada = null;
                  }),
                  onSeleccionar: _seleccionarRuta,
                ),
              ),
            ],
          );
        },
      ),
    );
  }

  // -------------------------------------------------------------------
  // MAPA
  // -------------------------------------------------------------------

  Widget _buildMapa(List<RutaModel> rutas) {
    final marcadores = <Marker>{};
    final polilineas = <Polyline>{};

    // 0. Marcador del CDL (si el administrador lo estableció).
    final config = ref.watch(configSistemaProvider).value ?? const <String, dynamic>{};
    final cdlLat = (config['cdlLat'] as num?)?.toDouble();
    final cdlLng = (config['cdlLng'] as num?)?.toDouble();
    if (cdlLat != null && cdlLng != null && _iconoCDL != null) {
      marcadores.add(
        Marker(
          markerId: const MarkerId('cdl'),
          position: LatLng(cdlLat, cdlLng),
          infoWindow: const InfoWindow(
            title: 'CDL — Centro de Cómputo Logístico',
            snippet: 'Punto de partida y retorno de las maletas',
          ),
          icon: _iconoCDL!,
          zIndex: 5,
          anchor: const Offset(0.5, 0.5),
        ),
      );
    }

    for (int i = 0; i < rutas.length; i++) {
      final ruta = rutas[i];
      final color = ColoresFlota.para(i);
      final seleccionada = ruta.id == _rutaSeleccionada;

      // 1. Autito en la última posición conocida.
      if (ruta.ultimaLat != null && ruta.ultimaLng != null) {
        final icono = _iconosAutos?[i] ?? BitmapDescriptor.defaultMarker;
        marcadores.add(
          Marker(
            markerId: MarkerId('auto_${ruta.id}'),
            position: LatLng(ruta.ultimaLat!, ruta.ultimaLng!),
            infoWindow: InfoWindow(
              title: '${ruta.choferNombre} · ${ruta.municipio}',
              snippet: 'Toca para ver tramos y paradas',
            ),
            icon: icono,
            zIndex: seleccionada ? 3 : 2,
            onTap: () => _seleccionarRuta(ruta.id),
            rotation: _rumboAproximado(ruta.id, ruta.ultimaLat!, ruta.ultimaLng!),
            flat: true,
          ),
        );
      }

      // 2. Recorrido real del bus (la línea que siguió), en su color.
      final puntos = ref.watch(recorridoRealProvider(ruta.id)).value ?? const [];
      final plano = <double>[
        for (final p in puntos) ...[
          (p['lat'] as num).toDouble(),
          (p['lng'] as num).toDouble(),
        ],
      ];
      if (plano.isNotEmpty) {
        final coords = <LatLng>[
          for (int j = 0; j + 1 < plano.length; j += 2) LatLng(plano[j], plano[j + 1]),
        ];
        polilineas.add(
          Polyline(
            polylineId: PolylineId('recorrido_${ruta.id}'),
            points: coords,
            color: color.withValues(alpha: seleccionada ? 1.0 : 0.55),
            width: seleccionada ? 7 : 4,
            jointType: JointType.round,
            geodesic: true,
            zIndex: seleccionada ? 2 : 1,
            onTap: () => _seleccionarRuta(ruta.id),
            consumeTapEvents: true,
          ),
        );

        // 3. Del bus seleccionado: tramos de parada sobre el mapa.
        if (seleccionada) {
          final paradas = _agruparParadas(puntos);
          for (int p = 0; p < paradas.length; p++) {
            final parada = paradas[p];
            marcadores.add(
              Marker(
                markerId: MarkerId('parada_${ruta.id}_$p'),
                position: LatLng(parada['lat'] as double, parada['lng'] as double),
                icon: BitmapDescriptor.defaultMarkerWithHue(BitmapDescriptor.hueRed),
                infoWindow: InfoWindow(
                  title: 'Parada ${p + 1} · ${parada['minutos']} min',
                  snippet: '${parada['horaInicio']} – ${parada['horaFin']}',
                ),
                zIndex: 4,
              ),
            );
          }
          // Recintos de la ruta seleccionada.
          for (final r in ruta.recintos) {
            marcadores.add(
              Marker(
                markerId: MarkerId('rec_${r.recintoId}'),
                position: LatLng(r.lat, r.lng),
                infoWindow: InfoWindow(
                  title: r.nombre,
                  snippet: r.completado ? 'Entregado' : 'Pendiente',
                ),
                icon: BitmapDescriptor.defaultMarkerWithHue(
                  r.completado ? BitmapDescriptor.hueGreen : BitmapDescriptor.hueOrange,
                ),
                zIndex: 1,
              ),
            );
          }
        }
      }
    }

    return GoogleMap(
      initialCameraPosition: const CameraPosition(target: LatLng(-17.3895, -66.1568), zoom: 11),
      markers: marcadores,
      polylines: polilineas,
      myLocationEnabled: true,
      myLocationButtonEnabled: true,
      onMapCreated: (c) => _mapController = c,
    );
  }

  /// Calcula un rumbo aproximado (grados) a partir de los dos últimos
  /// puntos GPS, para que el autito "mire" hacia donde avanza.
  double _rumboAproximado(String rutaId, double lat, double lng) {
    final puntos = ref.read(recorridoRealProvider(rutaId)).value ?? const [];
    if (puntos.length < 2) return 0;
    final p2 = puntos[puntos.length - 1];
    final p1 = puntos[puntos.length - 2];
    final dLat = (p2['lat'] as num).toDouble() - (p1['lat'] as num).toDouble();
    final dLng = (p2['lng'] as num).toDouble() - (p1['lng'] as num).toDouble();
    if (dLat == 0 && dLng == 0) return 0;
    final rad = math.atan2(dLng, dLat);
    return (rad * 180 / math.pi).clamp(0, 360).toDouble();
  }

  // -------------------------------------------------------------------
  // SELECCIÓN Y DETALLE (tramos)
  // -------------------------------------------------------------------

  void _seleccionarRuta(String rutaId) {
    setState(() => _rutaSeleccionada = rutaId);
    final rutaAsync = ref.read(rutasActivasProvider(_filtroMunicipio)).value;
    final ruta = rutaAsync?.where((r) => r.id == rutaId).firstOrNull;
    if (ruta != null && ruta.ultimaLat != null && _mapController != null) {
      _mapController!.animateCamera(
        CameraUpdate.newLatLngZoom(LatLng(ruta.ultimaLat!, ruta.ultimaLng!), 15),
      );
    }
    _mostrarTramos(rutaId);
  }

  /// Agrupa los puntos GPS marcados como parada en tramos continuos:
  /// una parada = secuencia de puntos inmóviles (≥5 s cada uno).
  List<Map<String, dynamic>> _agruparParadas(List<Map<String, dynamic>> puntos) {
    final ordenados = [...puntos]
      ..sort((a, b) => (a['timestamp'] as String? ?? '').compareTo(b['timestamp'] as String? ?? ''));

    final tramos = <Map<String, dynamic>>[];
    List<Map<String, dynamic>> actual = [];

    void cerrar() {
      if (actual.length < 2) {
        actual = [];
        return;
      }
      final inicio = DateTime.tryParse(actual.first['timestamp'] as String? ?? '');
      final fin = DateTime.tryParse(actual.last['timestamp'] as String? ?? '');
      if (inicio == null || fin == null) {
        actual = [];
        return;
      }
      final segundos = fin.difference(inicio).inSeconds;
      if (segundos < 5) {
        actual = [];
        return;
      }
      tramos.add({
        'inicio': inicio,
        'fin': fin,
        'lat': (actual.first['lat'] as num).toDouble(),
        'lng': (actual.first['lng'] as num).toDouble(),
        'minutos': (segundos / 60).round(),
        'horaInicio':
            '${inicio.hour.toString().padLeft(2, '0')}:${inicio.minute.toString().padLeft(2, '0')}',
        'horaFin': '${fin.hour.toString().padLeft(2, '0')}:${fin.minute.toString().padLeft(2, '0')}',
      });
      actual = [];
    }

    for (final p in ordenados) {
      final esParada = (p['tipoAnomalia'] as String? ?? '') == 'parada';
      if (esParada) {
        actual.add(p);
      } else {
        cerrar();
      }
    }
    cerrar();
    return tramos;
  }

  /// Hoja inferior con el detalle del bus: tramos de parada y recintos.
  Future<void> _mostrarTramos(String rutaId) async {
    final rutas = ref.read(rutasActivasProvider(_filtroMunicipio)).value ?? [];
    final ruta = rutas.where((r) => r.id == rutaId).firstOrNull;
    if (ruta == null) return;

    final puntos = ref.read(recorridoRealProvider(rutaId)).value ??
        const <Map<String, dynamic>>[];
    final paradas = _agruparParadas(puntos);
    final indiceColor = _indiceDe(rutaId);

    if (!mounted) return;
    await showModalBottomSheet(
      context: context,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      isScrollControlled: true,
      builder: (context) => DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.55,
        maxChildSize: 0.9,
        builder: (context, scrollCtrl) => SingleChildScrollView(
          controller: scrollCtrl,
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Container(
                  width: 44,
                  height: 4,
                  decoration: BoxDecoration(
                    color: Colors.grey.shade300,
                    borderRadius: BorderRadius.circular(2),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              Row(
                children: [
                  Container(
                    width: 16,
                    height: 16,
                    decoration: BoxDecoration(
                      color: ColoresFlota.para(indiceColor),
                      shape: BoxShape.circle,
                      boxShadow: AppColors.sombra3D(blur: 6, offset: Offset.zero),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      '${ruta.choferNombre} · ${ruta.municipio}',
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 18),
              const Text(
                'Tramos de parada (≥5 s detenidos):',
                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
              ),
              const SizedBox(height: 8),
              if (paradas.isEmpty)
                Text(
                  'Sin paradas prolongadas registradas hasta ahora. '
                  'Las paradas aparecen cuando el GPS detecta que el vehículo '
                  'estuvo detenido en un mismo punto.',
                  style: TextStyle(color: Colors.grey.shade600, fontSize: 12.5, height: 1.4),
                )
              else
                ...paradas.asMap().entries.map((e) {
                  final i = e.key;
                  final p = e.value;
                  final referencia = _recintoCercano(ruta, p['lat'] as double, p['lng'] as double);
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Tarjeta3D(
                      padding: const EdgeInsets.all(12),
                      child: Row(
                        children: [
                          BadgeNumero(numero: i + 1, color: AppColors.alerta, tamano: 26),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${p['horaInicio']} → ${p['horaFin']} · ${p['minutos']} min',
                                  style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                                ),
                                Text(
                                  referencia ?? 'Ubicación: ${(p['lat'] as double).toStringAsFixed(5)}, ${(p['lng'] as double).toStringAsFixed(5)}',
                                  style: TextStyle(fontSize: 11.5, color: Colors.grey.shade600),
                                ),
                              ],
                            ),
                          ),
                          const Icon(Icons.pause_circle_outline, color: AppColors.alerta, size: 20),
                        ],
                      ),
                    ),
                  );
                }),
              const SizedBox(height: 10),
              const Text(
                'Recintos de la ruta:',
                style: TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
              ),
              const SizedBox(height: 8),
              ...ruta.recintos.map((r) => ListTile(
                    dense: true,
                    contentPadding: EdgeInsets.zero,
                    leading: Icon(
                      r.completado ? Icons.check_circle_rounded : Icons.radio_button_unchecked,
                      color: r.completado ? AppColors.enRuta : Colors.grey,
                      size: 20,
                    ),
                    title: Text(r.nombre, style: const TextStyle(fontSize: 13)),
                    subtitle: r.horaLlegada != null
                        ? Text(
                            'Entregado ${r.horaLlegada!.hour.toString().padLeft(2, '0')}:${r.horaLlegada!.minute.toString().padLeft(2, '0')}',
                            style: const TextStyle(fontSize: 11),
                          )
                        : null,
                  )),
            ],
          ),
        ),
      ),
    );
  }

  String? _recintoCercano(RutaModel ruta, double lat, double lng) {
    const radio = 300.0;
    String? mejor;
    double minDist = radio;
    for (final r in ruta.recintos) {
      final d = _haversine(lat, lng, r.lat, r.lng);
      if (d < minDist) {
        minDist = d;
        mejor = 'Cerca de ${r.nombre}';
      }
    }
    return mejor;
  }

  double _haversine(double lat1, double lng1, double lat2, double lng2) {
    const r = 6371000.0;
    final dLat = _rad(lat2 - lat1);
    final dLng = _rad(lng2 - lng1);
    final a = math.sin(dLat / 2) * math.sin(dLat / 2) +
        math.cos(_rad(lat1)) * math.cos(_rad(lat2)) * math.sin(dLng / 2) * math.sin(dLng / 2);
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a));
  }

  double _rad(double d) => d * math.pi / 180;

  // -------------------------------------------------------------------
  // LISTA DE BUSES
  // -------------------------------------------------------------------

  int _indiceDe(String rutaId) {
    final rutas = ref.read(rutasActivasProvider(_filtroMunicipio)).value ?? [];
    final ordenadas = [...rutas]..sort((a, b) => a.choferId.compareTo(b.choferId));
    return ordenadas.indexWhere((r) => r.id == rutaId).clamp(0, ColoresFlota.colores.length - 1);
  }

  Widget _PanelBuses({
    required List<RutaModel> rutas,
    required String? seleccionada,
    required String? filtro,
    required ValueChanged<String?> onFiltroChanged,
    required ValueChanged<String> onSeleccionar,
  }) {
    return Container(
      decoration: const BoxDecoration(gradient: AppColors.gradienteFondo),
      child: Column(
        children: [
          // Filtro por municipio.
          Padding(
            padding: const EdgeInsets.all(12),
            child: DropdownButtonFormField<String>(
              value: filtro,
              decoration: const InputDecoration(
                labelText: 'Filtrar por municipio',
                prefixIcon: Icon(Icons.filter_alt_outlined),
                isDense: true,
              ),
              items: [
                const DropdownMenuItem(value: null, child: Text('Todos los municipios')),
                ...kMunicipiosFiltro.map((m) => DropdownMenuItem(value: m, child: Text(m))),
              ],
              onChanged: onFiltroChanged,
            ),
          ),
          Expanded(
            child: rutas.isEmpty
                ? const Center(child: Text('No hay buses activos', style: TextStyle(color: Colors.grey)))
                : ListView.separated(
                    padding: const EdgeInsets.fromLTRB(12, 4, 12, 16),
                    itemCount: rutas.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 8),
                    itemBuilder: (context, i) {
                      final ruta = rutas[i];
                      final esSel = ruta.id == seleccionada;
                      final color = ColoresFlota.para(i);
                      return Tarjeta3D(
                        onTap: () => onSeleccionar(ruta.id),
                        padding: const EdgeInsets.all(12),
                        gradiente: esSel
                            ? LinearGradient(colors: [
                                color.withValues(alpha: 0.14),
                                Colors.white,
                              ])
                            : null,
                        child: Row(
                          children: [
                            Container(
                              width: 14,
                              height: 14,
                              decoration: BoxDecoration(
                                color: color,
                                shape: BoxShape.circle,
                                boxShadow: AppColors.sombra3D(blur: 5, offset: Offset.zero, color: color),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    ruta.choferNombre,
                                    style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                  Text(
                                    '${ruta.municipio} · ${ruta.recintosCompletados}/${ruta.recintos.length} recintos',
                                    style: TextStyle(fontSize: 11, color: Colors.grey.shade600),
                                  ),
                                ],
                              ),
                            ),
                            const Icon(Icons.chevron_right, size: 18, color: Colors.grey),
                          ],
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }

  void _mostrarListaMovil(List<RutaModel> rutas) {
    showModalBottomSheet(
      context: context,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (context) => SafeArea(
        child: ListView(
          shrinkWrap: true,
          padding: const EdgeInsets.all(16),
          children: [
            Center(
              child: Container(
                width: 44,
                height: 4,
                decoration: BoxDecoration(
                  color: Colors.grey.shade300,
                  borderRadius: BorderRadius.circular(2),
                ),
              ),
            ),
            const SizedBox(height: 14),
            ...rutas.asMap().entries.map((e) {
              final i = e.key;
              final ruta = e.value;
              return ListTile(
                leading: Container(
                  width: 14,
                  height: 14,
                  decoration: BoxDecoration(color: ColoresFlota.para(i), shape: BoxShape.circle),
                ),
                title: Text(ruta.choferNombre, style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700)),
                subtitle: Text('${ruta.municipio} · ${ruta.recintosCompletados}/${ruta.recintos.length} recintos',
                    style: const TextStyle(fontSize: 12)),
                onTap: () {
                  Navigator.pop(context);
                  _seleccionarRuta(ruta.id);
                },
              );
            }),
          ],
        ),
      ),
    );
  }
}

const kMunicipiosFiltro = [
  'Cercado (Cochabamba)',
  'Quillacollo',
  'Sacaba',
  'Tiquipaya',
  'Colcapirhua',
  'Vinto',
  'Punata',
  'Cliza',
  'Aiquile',
  'Villa Tunari',
];
