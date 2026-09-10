import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../../core/theme/app_theme.dart';
import '../../providers/auth_provider.dart';
import '../../providers/core_providers.dart';
import '../../widgets/conexion_chip.dart';

/// Panel del encargado de CDL. Controla las maletas electorales en el
/// Centro de CÃ³mputo LogÃ­stico:
///
///  - SALIDA CDL: registra la maleta que sale del CDL (1er escaneo).
///  - INGRESO CDL: al volver, registra la maleta que ingresa al CDL (5Âº escaneo).
///
/// La carga de maletas al bus la realiza el chofer / encargado de bus
/// desde su propio dispositivo (pantalla de escaneo del chofer).
class PanelCDLScreen extends ConsumerStatefulWidget {
  const PanelCDLScreen({super.key});

  @override
  ConsumerState<PanelCDLScreen> createState() => _PanelCDLScreenState();
}

enum ModoCDL { salidaCDL, ingresoCDL }

class _PanelCDLScreenState extends ConsumerState<PanelCDLScreen> {
  final MobileScannerController _controller = MobileScannerController();
  ModoCDL _modo = ModoCDL.salidaCDL;
  bool _procesando = false;
  String? _ultimoCodigo;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final perfil = ref.watch(perfilUsuarioProvider).value;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Panel CDL'),
        actions: [
          const ConexionChip(),
          const SizedBox(width: 8),
          IconButton(
            icon: const Icon(Icons.logout),
            onPressed: () => ref.read(authRepositoryProvider).logout(),
          ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(12),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: SegmentedButton<ModoCDL>(
              segments: const [
                ButtonSegment(
                  value: ModoCDL.salidaCDL,
                  label: Text('Salida'),
                  icon: Icon(Icons.logout_outlined),
                ),
                ButtonSegment(
                  value: ModoCDL.ingresoCDL,
                  label: Text('Ingreso'),
                  icon: Icon(Icons.login_outlined),
                ),
              ],
              selected: {_modo},
                onSelectionChanged: (s) => setState(() => _modo = s.first),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 8, 12, 4),
            child: Text(
              _ayudaModo(),
              style: const TextStyle(fontSize: 12, color: Colors.grey),
              textAlign: TextAlign.center,
            ),
          ),
          if (_ultimoCodigo != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 4),
              child: Chip(
                label: Text('Ãšltimo: $_ultimoCodigo', style: const TextStyle(fontSize: 11)),
                backgroundColor: AppColors.acento.withValues(alpha: 0.15),
                side: const BorderSide(color: AppColors.acento),
              ),
            ),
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
                Align(
                  alignment: Alignment.bottomCenter,
                  child: Container(
                    width: double.infinity,
                    color: Colors.black54,
                    padding: const EdgeInsets.all(12),
                    child: const Text(
                      'Apunte la cÃ¡mara al cÃ³digo QR de la maleta electoral.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: Colors.white),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  String _ayudaModo() {
    switch (_modo) {
      case ModoCDL.salidaCDL:
        return 'Escanea las maletas que SALEN del CDL. '
            'El sistema las registra como ARMADAS. '
            'La carga al bus la hace el chofer con su dispositivo.';
      case ModoCDL.ingresoCDL:
        return 'Escanea las maletas que INGRESAN nuevamente al CDL al finalizar '
            'la jornada. Deben haber sido recogidas de su recinto.';
    }
  }

  Future<void> _onDetect(BarcodeCapture capture, dynamic perfil) async {
    if (_procesando || perfil == null) return;
    final codigo = capture.barcodes.firstOrNull?.rawValue;
    if (codigo == null || codigo == _ultimoCodigo) return;
    _ultimoCodigo = codigo;

    setState(() => _procesando = true);
    await _controller.stop();

    final scanRepo = ref.read(scanRepositoryProvider);
    double? lat;
    double? lng;
    try {
      final pos = await ref.read(locationServiceProvider).obtenerUltimaPosicion();
      if (pos != null) {
        lat = pos.latitude;
        lng = pos.longitude;
      }
    } catch (_) {}

    final resultado = switch (_modo) {
      ModoCDL.salidaCDL => await scanRepo.registrarEnCDL(
          codigoQr: codigo,
          operadorId: perfil.uid as String,
          operadorNombre: perfil.nombre as String,
          lat: lat,
          lng: lng,
        ),
      ModoCDL.ingresoCDL => await scanRepo.retornarACDL(
          codigoQr: codigo,
          operadorId: perfil.uid as String,
          operadorNombre: perfil.nombre as String,
          lat: lat,
          lng: lng,
        ),
    };

    if (!mounted) return;

    await showDialog(
      context: context,
      builder: (context) => AlertDialog(
        icon: Icon(
          resultado.esDuplicado
              ? Icons.warning_amber_rounded
              : (resultado.exitoso ? Icons.check_circle : Icons.block_rounded),
          color: resultado.esDuplicado
              ? AppColors.advertencia
              : (resultado.exitoso ? AppColors.enRuta : AppColors.alerta),
          size: 48,
        ),
        title: Text(
          resultado.esDuplicado
              ? 'Escaneo duplicado'
              : (resultado.exitoso ? 'Registrado' : 'Escaneo no permitido'),
        ),
        content: Text(resultado.mensaje),
        actions: [
          FilledButton(onPressed: () => Navigator.of(context).pop(), child: const Text('OK')),
        ],
      ),
    );

    setState(() => _procesando = false);
    await Future.delayed(const Duration(milliseconds: 800));
    await _controller.start();
  }
}

extension _FirstOrNull<T> on List<T> {
  T? get firstOrNull => isEmpty ? null : first;
}
