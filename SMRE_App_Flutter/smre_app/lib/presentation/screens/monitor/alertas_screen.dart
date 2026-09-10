import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../../core/theme/app_theme.dart';
import '../../../data/models/alerta_model.dart';
import '../../providers/core_providers.dart';
import '../../providers/ruta_provider.dart';
import '../../widgets/app_shell.dart';

class AlertasScreen extends ConsumerWidget {
  const AlertasScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final alertasAsync = ref.watch(alertasActivasProvider);
    final formato = DateFormat('dd/MM/yyyy HH:mm:ss');

    return AppShell(
      titulo: 'Alertas',
      seleccion: 1,
      body: alertasAsync.when(
        data: (alertas) {
          if (alertas.isEmpty) {
            return const Center(
              child: Text('No hay alertas activas en este momento.', style: TextStyle(color: Colors.grey)),
            );
          }
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: alertas.length,
            separatorBuilder: (_, __) => const SizedBox(height: 8),
            itemBuilder: (context, i) => _AlertaCard(
              alerta: alertas[i],
              formato: formato,
              onResolver: () => ref.read(alertaRepositoryProvider).resolver(alertas[i].id),
            ),
          );
        },
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (e, _) => Center(child: Text('Error: $e')),
      ),
    );
  }
}

class _AlertaCard extends StatelessWidget {
  final AlertaModel alerta;
  final DateFormat formato;
  final VoidCallback onResolver;

  const _AlertaCard({required this.alerta, required this.formato, required this.onResolver});

  @override
  Widget build(BuildContext context) {
    return Card(
      child: ListTile(
        leading: const Icon(Icons.warning_amber_rounded, color: AppColors.alerta),
        title: Text(
          '${tipoAlertaLabel(alerta.tipo)} · ${alerta.choferNombre}',
          style: const TextStyle(fontWeight: FontWeight.bold),
        ),
        subtitle: Text('${alerta.detalle}\n${formato.format(alerta.timestamp)}'),
        isThreeLine: true,
        trailing: OutlinedButton(onPressed: onResolver, child: const Text('Marcar resuelto')),
      ),
    );
  }
}
