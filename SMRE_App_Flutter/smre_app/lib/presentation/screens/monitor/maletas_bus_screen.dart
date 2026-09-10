import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_theme.dart';
import '../../widgets/app_shell.dart';

/// RF10: muestra qué maletas electorales porta cada bus en un momento dado,
/// agrupadas por busId con su estado actual.
class MaletasBusScreen extends ConsumerWidget {
  const MaletasBusScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final maletasStream = FirebaseFirestore.instance
        .collection('maletas_electorales')
        .where('busId', isNotEqualTo: '')
        .snapshots();

    return AppShell(
      titulo: 'Maletas por bus',
      seleccion: 3,
      body: StreamBuilder<QuerySnapshot<Map<String, dynamic>>>(
        stream: maletasStream,
        builder: (context, snapshot) {
          if (!snapshot.hasData) return const Center(child: CircularProgressIndicator());
          final docs = snapshot.data!.docs;
          if (docs.isEmpty) {
            return const Center(
              child: Text(
                'Aún no hay maletas cargadas a ningún bus.\n'
                'Use el Panel CDL → "Asignar a bus" para cargarlas.',
                textAlign: TextAlign.center,
                style: TextStyle(color: Colors.grey),
              ),
            );
          }

          // Agrupar por busId.
          final porBus = <String, List<QueryDocumentSnapshot<Map<String, dynamic>>>>{};
          for (final doc in docs) {
            final busId = doc.data()['busId'] as String? ?? 'SIN BUS';
            porBus.putIfAbsent(busId, () => []).add(doc);
          }
          final buses = porBus.keys.toList()..sort();

          return ListView.builder(
            padding: const EdgeInsets.all(16),
            itemCount: buses.length,
            itemBuilder: (context, i) {
              final busId = buses[i];
              final maletas = porBus[busId]!..sort((a, b) {
                final ca = (a.data()['codigoQr'] ?? a.id).toString();
                final cb = (b.data()['codigoQr'] ?? b.id).toString();
                return ca.compareTo(cb);
              });
              return Card(
                margin: const EdgeInsets.only(bottom: 12),
                child: ExpansionTile(
                  initiallyExpanded: buses.length == 1,
                  leading: const Icon(Icons.directions_bus_outlined),
                  title: Text(busId, style: const TextStyle(fontWeight: FontWeight.bold)),
                  subtitle: Text('${maletas.length} maletas electorales'),
                  children: maletas
                      .map((m) => _MaletaTile(codigo: (m.data()['codigoQr'] ?? m.id).toString(), data: m.data()))
                      .toList(),
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class _MaletaTile extends StatelessWidget {
  final String codigo;
  final Map<String, dynamic> data;
  const _MaletaTile({required this.codigo, required this.data});

  @override
  Widget build(BuildContext context) {
    final estado = data['estado'] as String? ?? '—';
    final chofer = data['choferAsignadoId'] as String? ?? '';
    final recinto = data['recintoEntregaId'] as String?;

    return ListTile(
      dense: true,
      leading: const Icon(Icons.work_outline, size: 20),
      title: Text('Maleta $codigo', style: const TextStyle(fontSize: 13)),
      subtitle: Text(
        [
          if (chofer.isNotEmpty) 'Chofer: ${chofer.substring(0, chofer.length > 8 ? 8 : chofer.length)}…',
          if (recinto != null && recinto.isNotEmpty) 'Recinto: $recinto',
        ].join(' · '),
        style: const TextStyle(fontSize: 11),
      ),
      trailing: _EstadoChip(estado: estado),
    );
  }
}

class _EstadoChip extends StatelessWidget {
  final String estado;
  const _EstadoChip({required this.estado});

  @override
  Widget build(BuildContext context) {
    final (label, color) = switch (estado) {
      'armada' => ('ARMADA', Colors.blueGrey),
      'enTransito' => ('EN TRÁNSITO', AppColors.acento),
      'entregada' => ('ENTREGADA', AppColors.enRuta),
      'enUso' => ('EN USO', AppColors.enRuta),
      'recolectada' => ('RECOLECTADA', AppColors.advertencia),
      'retornada' => ('RETORNADA', AppColors.primario),
      _ => (estado.toUpperCase(), Colors.grey),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.15),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: color),
      ),
      child: Text(label, style: TextStyle(fontSize: 10, color: color, fontWeight: FontWeight.bold)),
    );
  }
}
