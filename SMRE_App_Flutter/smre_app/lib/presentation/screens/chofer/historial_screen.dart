import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../../data/models/ruta_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/ruta_provider.dart';

class HistorialScreen extends ConsumerWidget {
  const HistorialScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final perfil = ref.watch(perfilUsuarioProvider).value;

    return Scaffold(
      appBar: AppBar(title: const Text('Mi historial')),
      body: perfil == null
          ? const Center(child: CircularProgressIndicator())
          : _Historial(choferId: perfil.uid),
    );
  }
}

class _Historial extends ConsumerWidget {
  final String choferId;
  const _Historial({required this.choferId});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final historialAsync = ref.watch(historialChoferProvider(choferId));
    final formato = DateFormat('dd/MM/yyyy HH:mm');

    return historialAsync.when(
      data: (rutas) {
        if (rutas.isEmpty) {
          return const Center(child: Text('Aún no hay rutas registradas.'));
        }
        return ListView.separated(
          padding: const EdgeInsets.all(12),
          itemCount: rutas.length,
          separatorBuilder: (_, __) => const SizedBox(height: 8),
          itemBuilder: (context, i) {
            final r = rutas[i];
            return Card(
              child: ListTile(
                leading: Icon(
                  r.tipo == TipoRuta.ida ? Icons.north_east : Icons.south_west,
                ),
                title: Text('${r.municipio} · ${r.tipo == TipoRuta.ida ? "Ida" : "Retorno"}'),
                subtitle: Text(
                  'Creada: ${formato.format(r.creadaEn)}\n'
                  'Recintos: ${r.recintosCompletados}/${r.recintos.length} · Estado: ${r.estado.name}',
                ),
                isThreeLine: true,
              ),
            );
          },
        );
      },
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (e, _) => Center(child: Text('Error: $e')),
    );
  }
}
