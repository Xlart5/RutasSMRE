import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'core_providers.dart';

/// Stream reactivo de escaneos QR pendientes de sincronizar,
/// para mostrar en la UI (chip de conexión, pantallas de escaneo).
final escaneosPendientesProvider = StreamProvider<int>((ref) {
  final queue = ref.watch(escaneoQueueProvider);
  final controller = StreamController<int>.broadcast();
  void emitir() => controller.add(queue.cantidadPendiente);
  emitir();
  final sub = queue.cambios.listen((_) => emitir());
  ref.onDispose(() {
    sub.cancel();
    controller.close();
  });
  return controller.stream;
});
