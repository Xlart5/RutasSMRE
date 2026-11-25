import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hive_flutter/hive_flutter.dart';

import 'core/theme/app_theme.dart';
import 'data/local/escaneo_queue.dart';
import 'data/local/maleta_cache.dart';
import 'data/local/offline_queue.dart';
import 'data/local/ruta_cache.dart';
import 'data/models/evento_qr_model.dart';
import 'data/models/evento_qr_model_adapter.dart';
import 'data/models/punto_gps_model.dart';
import 'firebase_options.dart';
import 'presentation/providers/core_providers.dart';
import 'presentation/router/app_router.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  await Firebase.initializeApp(options: DefaultFirebaseOptions.currentPlatform);

  await Hive.initFlutter();
  Hive.registerAdapter(PuntoGpsModelAdapter()); 
  Hive.registerAdapter(EventoQRModelAdapter());
  await Hive.openBox<PuntoGpsModel>(OfflineQueue.boxName);
  await Hive.openBox<EventoQRModel>(EscaneoQueue.boxName);
  await MaletaCache.init();
  await RutaCache.init();
  await Hive.openBox('smre_config');

  runApp(const ProviderScope(child: SmreApp()));
}

class SmreApp extends ConsumerStatefulWidget {
  const SmreApp({super.key});

  @override
  ConsumerState<SmreApp> createState() => _SmreAppState();
}

class _SmreAppState extends ConsumerState<SmreApp> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    //
    if (state == AppLifecycleState.resumed) {
      ref.read(syncServiceProvider).solicitarSincronizacion();
    }
  }

  @override
  Widget build(BuildContext context) {
    final router = ref.watch(routerProvider);

    return MaterialApp.router(
      title: 'SMRE - Tribunal Electoral Departamental de Cochabamba',
      debugShowCheckedModeBanner: false,
      theme: AppTheme.light(),
      routerConfig: router,
    );
  }
}
