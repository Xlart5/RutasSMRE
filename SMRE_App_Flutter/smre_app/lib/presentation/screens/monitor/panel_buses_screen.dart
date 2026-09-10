import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/ui_kit.dart';
import '../../../data/models/ruta_model.dart';
import '../../widgets/app_shell.dart';

/// Panel de buses en tiempo real:
///  - Qué buses iniciaron su seguimiento GPS (latiendo vs sin señal vs sin iniciar).
///  - Qué buses ya tienen maletas electorales cargadas.
///  - Qué maletas lleva cada bus dentro (en tránsito / recolectadas) y
///    cuáles quedaron entregadas en recintos.
class PanelBusesScreen extends ConsumerWidget {
  const PanelBusesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final rutasStream = FirebaseFirestore.instance
        .collection('rutas')
        .where('estado', whereNotIn: ['finalizada'])
        .snapshots();

    // Todas las maletas asignadas a algún chofer (en una sola consulta).
    final maletasStream = FirebaseFirestore.instance
        .collection('maletas_electorales')
        .where('choferAsignadoId', isGreaterThan: '')
        .snapshots();

    return AppShell(
      titulo: 'Panel de buses',
      seleccion: 2,
      body: Container(
        decoration: const BoxDecoration(gradient: AppColors.gradienteFondo),
        child: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
          stream: rutasStream,
          builder: (context, snapRutas) {
            return StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
              stream: maletasStream,
              builder: (context, snapMaletas) {
                if (!snapRutas.hasData || !snapMaletas.hasData) {
                  return const Center(child: CircularProgressIndicator());
                }

                final rutas = snapRutas.data!.docs
                    .map((d) => RutaModel.fromMap(d.id, d.data()))
                    .toList()
                  ..sort((a, b) => a.choferNombre.compareTo(b.choferNombre));

                // Agrupar maletas por chofer.
                final maletasPorChofer = <String, List<Map<String, dynamic>>>{};
                for (final doc in snapMaletas.data!.docs) {
                  final chofer = doc.data()['choferAsignadoId'] as String? ?? '';
                  if (chofer.isNotEmpty) {
                    maletasPorChofer.putIfAbsent(chofer, () => []).add(doc.data());
                  }
                }

                if (rutas.isEmpty) {
                  return const _EstadoVacio(
                    icono: Icons.directions_bus_outlined,
                    mensaje: 'No hay buses en servicio ahora.\n'
                        'Los buses aparecerán cuando el admin asigne rutas\n'
                        'y los choferes inicien su jornada.',
                  );
                }

                return ListView.separated(
                  padding: const EdgeInsets.all(16),
                  itemCount: rutas.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 10),
                  itemBuilder: (context, i) {
                    final ruta = rutas[i];
                    final maletas = maletasPorChofer[ruta.choferId] ?? const [];
                    return EntradaAnimada(
                      orden: i % 8,
                      child: _TarjetaBus(ruta: ruta, maletas: maletas),
                    );
                  },
                );
              },
            );
          },
        ),
      ),
    );
  }
}

class _TarjetaBus extends StatelessWidget {
  final RutaModel ruta;
  final List<Map<String, dynamic>> maletas;

  const _TarjetaBus({required this.ruta, required this.maletas});

  String get _busId {
    for (final m in maletas) {
      final b = m['busId'] as String?;
      if (b != null && b.isNotEmpty) return b;
    }
    return 'SIN BUS';
  }

  /// Estado del GPS según la última actualización de ubicación.
  ({String label, Color color, IconData icono}) get _estadoGps {
    final ultima = ruta.ultimaActualizacion;
    final activo = ultima != null && DateTime.now().difference(ultima) < const Duration(minutes: 3);
    if (activo) {
      return (label: 'GPS EN VIVO', color: AppColors.enRuta, icono: Icons.gps_fixed_rounded);
    }
    if (ruta.estado == EstadoRuta.asignada) {
      return (label: 'GPS SIN INICIAR', color: Colors.grey, icono: Icons.gps_off_rounded);
    }
    return (
      label: 'SIN SEÑAL',
      color: AppColors.advertencia,
      icono: Icons.signal_wifi_statusbar_connected_no_internet_4,
    );
  }

  List<Map<String, dynamic>> _maletasEnEstado(List<String> estados) =>
      maletas.where((m) => estados.contains(m['estado'] as String? ?? '')).toList();

  String _hace(DateTime? t) {
    if (t == null) return '—';
    final d = DateTime.now().difference(t);
    if (d.inMinutes < 1) return 'hace instantes';
    if (d.inMinutes < 60) return 'hace ${d.inMinutes} min';
    if (d.inHours < 24) return 'hace ${d.inHours} h';
    return 'hace ${d.inDays} d';
  }

  @override
  Widget build(BuildContext context) {
    final gps = _estadoGps;
    final enBus = _maletasEnEstado(['enTransito']);
    final enVuelta = _maletasEnEstado(['recolectada']);
    final entregadas = _maletasEnEstado(['entregada', 'enUso']);
    final tieneMaletas = maletas.isNotEmpty;
    final progreso = ruta.recintos.isEmpty ? 0.0 : ruta.recintosCompletados / ruta.recintos.length;

    return Tarjeta3D(
      padding: EdgeInsets.zero,
      child: Theme(
        data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
        child: ExpansionTile(
          initiallyExpanded: false,
          shape: const Border(),
          title: Padding(
            padding: const EdgeInsets.symmetric(vertical: 8),
            child: Row(
              children: [
                // Icono del bus con gradiente.
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    gradient: AppColors.gradientePrimario,
                    borderRadius: BorderRadius.circular(12),
                    boxShadow: AppColors.sombra3D(blur: 8, offset: const Offset(0, 3)),
                  ),
                  child: const Icon(Icons.directions_bus_rounded, color: Colors.white, size: 22),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Bus $_busId',
                        style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15),
                      ),
                      Text(
                        '${ruta.choferNombre} · ${ruta.municipio}',
                        style: TextStyle(fontSize: 12, color: Colors.grey.shade600),
                      ),
                    ],
                  ),
                ),
                // Chip de estado GPS.
                AnimatedContainer(
                  duration: const Duration(milliseconds: 300),
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                  decoration: BoxDecoration(
                    color: gps.color.withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: gps.color),
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (gps.label == 'GPS EN VIVO')
                        PuntoEnVivo(color: gps.color, tamano: 7)
                      else
                        Icon(gps.icono, size: 13, color: gps.color),
                      const SizedBox(width: 5),
                      Text(
                        gps.label,
                        style: TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w900,
                          color: gps.color,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
          subtitle: Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const SizedBox(height: 6),
                // Contadores de maletas (responsive: se envuelven).
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    _ContadorMaletas(
                      cantidad: enBus.length,
                      etiqueta: 'en bus',
                      color: AppColors.acento,
                      icono: Icons.work_outlined,
                    ),
                    _ContadorMaletas(
                      cantidad: entregadas.length,
                      etiqueta: 'en recintos',
                      color: AppColors.enRuta,
                      icono: Icons.location_on_outlined,
                    ),
                    _ContadorMaletas(
                      cantidad: enVuelta.length,
                      etiqueta: 'de vuelta',
                      color: AppColors.advertencia,
                      icono: Icons.u_turn_left,
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                // Progreso de recintos.
                Row(
                  children: [
                    Expanded(
                      child: ClipRRect(
                        borderRadius: BorderRadius.circular(6),
                        child: LinearProgressIndicator(
                          value: progreso,
                          minHeight: 6,
                          backgroundColor: Colors.grey.shade200,
                          valueColor: const AlwaysStoppedAnimation(AppColors.enRuta),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      '${ruta.recintosCompletados}/${ruta.recintos.length} recintos',
                      style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: Colors.grey.shade700),
                    ),
                  ],
                ),
                Text(
                  'Última señal GPS: ${_hace(ruta.ultimaActualizacion)}',
                  style: TextStyle(fontSize: 10.5, color: Colors.grey.shade500),
                ),
              ],
            ),
          ),
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 4, 16, 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Divider(),
                  const SizedBox(height: 4),
                  Text(
                    tieneMaletas
                        ? 'Maletas asignadas a este chofer (${maletas.length}):'
                        : 'Este bus aún no tiene maletas cargadas.\n'
                            'El chofer debe escanearlas con "Al bus".',
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                      color: tieneMaletas ? AppColors.primario : Colors.grey.shade600,
                    ),
                  ),
                  const SizedBox(height: 8),
                  if (tieneMaletas)
                    ...maletas.map((m) {
                      final codigo = m['codigoQr'] as String? ?? '—';
                      final estado = m['estado'] as String? ?? '—';
                      final recinto = m['recintoEntregaId'] as String?;
                      return Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Row(
                          children: [
                            const Icon(Icons.work_outline, size: 16, color: Colors.grey),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                'Maleta $codigo${recinto != null && recinto.isNotEmpty ? ' · $recinto' : ''}',
                                style: const TextStyle(fontSize: 12.5),
                              ),
                            ),
                            _ChipEstadoMaleta(estado: estado),
                          ],
                        ),
                      );
                    }),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ContadorMaletas extends StatelessWidget {
  final int cantidad;
  final String etiqueta;
  final Color color;
  final IconData icono;

  const _ContadorMaletas({
    required this.cantidad,
    required this.etiqueta,
    required this.color,
    required this.icono,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icono, size: 14, color: color),
          const SizedBox(width: 5),
          Text(
            '$cantidad ${cantidad == 1 ? "maleta" : "maletas"} $etiqueta',
            style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: color),
          ),
        ],
      ),
    );
  }
}

class _ChipEstadoMaleta extends StatelessWidget {
  final String estado;
  const _ChipEstadoMaleta({required this.estado});

  @override
  Widget build(BuildContext context) {
    final (label, color) = switch (estado) {
      'armada' => ('ARMADA', Colors.blueGrey),
      'enTransito' => ('EN BUS', AppColors.acento),
      'entregada' => ('ENTREGADA', AppColors.enRuta),
      'enUso' => ('EN USO', AppColors.enRuta),
      'recolectada' => ('DE VUELTA', AppColors.advertencia),
      'retornada' => ('RETORNADA', AppColors.primario),
      _ => (estado.toUpperCase(), Colors.grey),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.13),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: color),
      ),
      child: Text(
        label,
        style: TextStyle(fontSize: 9.5, color: color, fontWeight: FontWeight.w900),
      ),
    );
  }
}

class _EstadoVacio extends StatelessWidget {
  final IconData icono;
  final String mensaje;
  const _EstadoVacio({required this.icono, required this.mensaje});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(icono, size: 52, color: Colors.grey.shade400),
          const SizedBox(height: 12),
          Text(
            mensaje,
            textAlign: TextAlign.center,
            style: TextStyle(color: Colors.grey.shade600, fontSize: 13, height: 1.5),
          ),
        ],
      ),
    );
  }
}
