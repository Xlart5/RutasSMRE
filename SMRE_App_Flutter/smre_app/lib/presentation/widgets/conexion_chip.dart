import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/theme/app_theme.dart';
import '../../core/widgets/ui_kit.dart';
import '../providers/core_providers.dart';

/// Chip animado de estado de conexión con contador de pendientes de sync.
class ConexionChip extends ConsumerWidget {
  const ConexionChip({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final enLinea = ref.watch(enLineaProvider).value ?? true;
    final pendientes = ref.watch(pendientesSyncProvider).value ?? 0;

    final color = enLinea ? AppColors.enRuta : AppColors.advertencia;
    final texto = enLinea
        ? (pendientes > 0 ? 'Sincronizando $pendientes' : 'En línea')
        : 'Sin conexión · $pendientes';

    return AnimatedContainer(
      duration: const Duration(milliseconds: 350),
      curve: Curves.easeOut,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.14),
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: Colors.white.withValues(alpha: 0.35)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          PuntoEnVivo(color: color, tamano: 8),
          const SizedBox(width: 6),
          Text(
            texto,
            style: const TextStyle(
              color: Colors.white,
              fontSize: 11,
              fontWeight: FontWeight.w700,
            ),
          ),
        ],
      ),
    );
  }
}
