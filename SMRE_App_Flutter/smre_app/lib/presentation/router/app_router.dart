import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../data/models/usuario_model.dart';
import '../providers/auth_provider.dart';
import '../screens/admin/admin_screen.dart';
import '../screens/auth/completar_perfil_screen.dart';
import '../screens/auth/login_screen.dart';
import '../screens/bus/asignacion_screen.dart';
import '../screens/chofer/historial_screen.dart';
import '../screens/chofer/ruta_screen.dart';
import '../screens/chofer/scan_screen.dart';
import '../screens/cdl/panel_cdl_screen.dart';
import '../screens/monitor/alertas_screen.dart';
import '../screens/monitor/dashboard_screen.dart';
import '../screens/monitor/maletas_bus_screen.dart';
import '../screens/monitor/panel_buses_screen.dart';
import '../screens/ruta_optima_screen.dart';

final routerProvider = Provider<GoRouter>((ref) {
  return GoRouter(
    initialLocation: '/login',
    refreshListenable: _AuthRefreshNotifier(ref),
    redirect: (context, state) {
      final perfilAsync = ref.read(perfilUsuarioProvider);
      final enLogin = state.matchedLocation == '/login';

      if (perfilAsync.isLoading) return null;

      final perfil = perfilAsync.value;

      if (perfil == null) {
        return enLogin ? null : '/login';
      }
      if (enLogin) {
        return _rutaInicialPara(perfil.rol);
      }
      // RF14: los choferes deben completar su información al primer ingreso.
      final requiereDatos = perfil.rol == RolUsuario.chofer && !perfil.perfilCompleto;
      if (requiereDatos && state.matchedLocation != '/completar-perfil') {
        return '/completar-perfil';
      }
      if (!requiereDatos && state.matchedLocation == '/completar-perfil') {
        return _rutaInicialPara(perfil.rol);
      }
      return null;
    },
    routes: [
      GoRoute(path: '/login', builder: (context, state) => const LoginScreen()),
      GoRoute(path: '/completar-perfil', builder: (context, state) => const CompletarPerfilScreen()),

      // --- App móvil (rol chofer) ---
      GoRoute(path: '/chofer/ruta', builder: (context, state) => const RutaScreen()),
      GoRoute(path: '/chofer/escaneo', builder: (context, state) => const ScanScreen()),
      GoRoute(path: '/chofer/historial', builder: (context, state) => const HistorialScreen()),

      // --- Ruta óptima (chofer y administrador) ---
      GoRoute(path: '/ruta-optima', builder: (context, state) => const RutaOptimaScreen()),

      // --- CDL: Panel del encargado de CDL (salida / asignación / ingreso) ---
      GoRoute(path: '/cdl/panel', builder: (context, state) => const PanelCDLScreen()),

      // --- Bus: Asignación de maletas ---
      GoRoute(path: '/bus/asignacion', builder: (context, state) => const AsignacionBusScreen()),

      // --- Panel web (monitorizador / administrador) ---
      GoRoute(path: '/monitor/dashboard', builder: (context, state) => const DashboardScreen()),
      GoRoute(path: '/monitor/alertas', builder: (context, state) => const AlertasScreen()),
      GoRoute(path: '/monitor/buses', builder: (context, state) => const PanelBusesScreen()),
      GoRoute(path: '/monitor/maletas', builder: (context, state) => const MaletasBusScreen()),
      GoRoute(path: '/admin', builder: (context, state) => const AdminScreen()),
    ],
  );
});

String _rutaInicialPara(RolUsuario rol) {
  switch (rol) {
    case RolUsuario.chofer:
      return '/chofer/ruta';
    case RolUsuario.monitorizador:
      return '/monitor/dashboard';
    case RolUsuario.administrador:
      return '/admin';
  }
}

class _AuthRefreshNotifier extends ChangeNotifier {
  _AuthRefreshNotifier(Ref ref) {
    ref.listen(perfilUsuarioProvider, (_, __) => notifyListeners());
  }
}