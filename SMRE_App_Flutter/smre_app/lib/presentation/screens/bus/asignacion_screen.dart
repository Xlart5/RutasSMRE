import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../../core/theme/app_theme.dart';
import '../../providers/auth_provider.dart';
import '../../providers/core_providers.dart';

class AsignacionBusScreen extends ConsumerStatefulWidget {
  const AsignacionBusScreen({super.key});

  @override
  ConsumerState<AsignacionBusScreen> createState() => _AsignacionBusScreenState();
}

class _AsignacionBusScreenState extends ConsumerState<AsignacionBusScreen> {
  final MobileScannerController _controller = MobileScannerController();
  bool _procesando = false;
  final _busIdCtrl = TextEditingController(text: 'BUS-001');

  String get _busId => _busIdCtrl.text.trim().isEmpty ? 'BUS-001' : _busIdCtrl.text.trim();

  @override
  void dispose() {
    _controller.dispose();
    _busIdCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final perfil = ref.watch(perfilUsuarioProvider).value;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Asignar maletas al bus'),
        actions: [
          Padding(
            padding: const EdgeInsets.all(8),
            child: Center(
              child: Text('Bus: $_busId',
                  style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
            ),
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(16),
            child: TextField(
              controller: _busIdCtrl,
              decoration: const InputDecoration(
                labelText: 'ID del bus',
                prefixIcon: Icon(Icons.directions_bus),
              ),
              onChanged: (_) => setState(() {}),
            ),
          ),
          const SizedBox(height: 8),
          const Text(
            'Escanee las maletas para asignarlas a este bus',
            style: TextStyle(color: Colors.grey),
          ),
          const SizedBox(height: 8),
          Expanded(
            child: Stack(
              children: [
                MobileScanner(
                  controller: _controller,
                  onDetect: (capture) => _onDetect(capture, perfil),
                ),
                if (_procesando)
                  Container(
                    color: Colors.black45,
                    child: const Center(child: CircularProgressIndicator(color: Colors.white)),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _onDetect(BarcodeCapture capture, dynamic perfil) async {
    if (_procesando || perfil == null) return;
    final codigo = capture.barcodes.firstOrNull?.rawValue;
    if (codigo == null) return;

    setState(() => _procesando = true);
    await _controller.stop();

    final repo = ref.read(scanRepositoryProvider);
    final resultado = await repo.asignarAlBus(
      codigoQr: codigo,
      operadorId: perfil.uid as String,
      operadorNombre: perfil.nombre as String,
      busId: _busId,
    );

    if (!mounted) return;
    setState(() => _procesando = false);

    await showDialog(
      context: context,
      builder: (context) => AlertDialog(
        icon: Icon(
          resultado.exitoso ? Icons.check_circle : Icons.warning_amber_rounded,
          color: resultado.exitoso ? AppColors.enRuta : AppColors.alerta,
          size: 48,
        ),
        title: Text(resultado.exitoso ? 'Asignada al bus' : 'Atención'),
        content: Text(resultado.mensaje),
        actions: [
          FilledButton(onPressed: () => Navigator.of(context).pop(), child: const Text('OK')),
        ],
      ),
    );
    await _controller.start();
  }
}

extension _FirstOrNull<T> on List<T> {
  T? get firstOrNull => isEmpty ? null : first;
}
