import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../core/theme/app_theme.dart';
import '../../data/models/usuario_model.dart';
import '../providers/auth_provider.dart';
import '../providers/core_providers.dart';

/// Layout compartido para las pantallas web (monitorizador / administrador):
/// barra lateral de navegación + contenido. En pantallas angostas colapsa
/// a un Drawer, de modo que el mismo código también sirve como respaldo
/// si se abre el panel desde un dispositivo móvil.
class AppShell extends ConsumerWidget {
  final String titulo;
  final int seleccion;
  final Widget body;

  const AppShell({super.key, required this.titulo, required this.seleccion, required this.body});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final perfil = ref.watch(perfilUsuarioProvider).value;
    final esAncho = MediaQuery.of(context).size.width >= 900;

    final nav = _NavRail(seleccion: seleccion, rol: perfil?.rol ?? RolUsuario.monitorizador);

    return Scaffold(
      appBar: AppBar(
        title: Text(titulo),
        flexibleSpace: Container(decoration: const BoxDecoration(gradient: AppColors.gradientePrimario)),
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(bottom: Radius.circular(18)),
        ),
        elevation: 8,
        shadowColor: AppColors.primario.withValues(alpha: 0.5),
        actions: [
          if (perfil != null)
            Padding(
              padding: const EdgeInsets.only(right: 16),
              child: Row(
                children: [
                  Text(perfil.nombre, style: const TextStyle(color: Colors.white)),
                  const SizedBox(width: 8),
                  IconButton(
                    icon: const Icon(Icons.logout),
                    tooltip: 'Cerrar sesión',
                    onPressed: () => ref.read(authRepositoryProvider).logout(),
                  ),
                ],
              ),
            ),
        ],
      ),
      drawer: esAncho ? null : Drawer(child: nav),
      backgroundColor: AppColors.fondo,
      body: Row(
        children: [
          if (esAncho) SizedBox(width: 220, child: nav),
          Expanded(child: body),
        ],
      ),
    );
  }
}

class _NavRail extends StatelessWidget {
  final int seleccion;
  final RolUsuario rol;
  const _NavRail({required this.seleccion, required this.rol});

  @override
  Widget build(BuildContext context) {
    final items = <_NavItem>[
      _NavItem('Mapa en tiempo real', Icons.map_outlined, '/monitor/dashboard'),
      _NavItem('Panel de buses', Icons.directions_bus_outlined, '/monitor/buses'),
      _NavItem('Alertas', Icons.warning_amber_outlined, '/monitor/alertas'),
      _NavItem('Maletas por bus', Icons.work_outline, '/monitor/maletas'),
      _NavItem('Panel CDL', Icons.warehouse_outlined, '/cdl/panel'),
      if (rol == RolUsuario.administrador) _NavItem('Administración', Icons.settings_outlined, '/admin'),
    ];

    return Container(
      color: AppColors.primario.withOpacity(0.04),
      child: ListView(
        padding: const EdgeInsets.symmetric(vertical: 12),
        children: items.asMap().entries.map((e) {
          final i = e.key;
          final item = e.value;
          return ListTile(
            selected: i == seleccion,
            leading: Icon(item.icon, color: i == seleccion ? AppColors.primario : Colors.grey[700]),
            title: Text(item.label,
                style: TextStyle(color: i == seleccion ? AppColors.primario : Colors.grey[800])),
            onTap: () => context.go(item.route),
          );
        }).toList(),
      ),
    );
  }
}

class _NavItem {
  final String label;
  final IconData icon;
  final String route;
  _NavItem(this.label, this.icon, this.route);
}
