import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:hive_flutter/hive_flutter.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../../../core/theme/app_theme.dart';
import '../../../data/models/evento_qr_model.dart';
import '../../../data/models/ruta_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/core_providers.dart';
import '../../providers/ruta_provider.dart';

enum ModoEscaneo { asignarBus, entregaRecinto, recogidaBus }

/// Radio (en metros) dentro del cual se permite escanear una maleta
/// para bajarla/subirla en un recinto electoral (geocerca).
const double kRadioEscaneoRecintoMetros = 500;

class ScanScreen extends ConsumerStatefulWidget {
  const ScanScreen({super.key});

  @override
  ConsumerState<ScanScreen> createState() => _ScanScreenState();
}

class _ScanScreenState extends ConsumerState<ScanScreen> {
  final MobileScannerController _controller = MobileScannerController();
  final _busCtrl = TextEditingController();
  ModoEscaneo _modo = ModoEscaneo.asignarBus;
  bool _procesando = false;
  String? _ultimoCodigoEscaneado;

  @override
  void initState() {
    super.initState();
    _busCtrl.text = Hive.box('smre_config').get('ultimo_bus', defaultValue: '') as String? ?? '';
    WidgetsBinding.instance.addPostFrameCallback((_) => _precargarMaletas());
  }

  /// Precarga en cachÃ© local las maletas asignadas a este chofer para
  /// poder validar entregas/recogidas incluso sin conexiÃ³n.
  Future<void> _precargarMaletas() async {
    final perfil = ref.read(perfilUsuarioProvider).value;
    if (perfil != null) {
      await ref.read(scanRepositoryProvider).precargarMaletasChofer(perfil.uid);
      final placa = perfil.vehiculoPlaca;
      if (mounted && _busCtrl.text.isEmpty && placa != null && placa.isNotEmpty) {
        setState(() => _busCtrl.text = placa);
      }
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    _busCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final perfil = ref.watch(perfilUsuarioProvider).value;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Escanear maleta electoral'),
        actions: [
          if (_ultimoCodigoEscaneado != null)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: Chip(
                label: Text(_ultimoCodigoEscaneado!, style: const TextStyle(fontSize: 11)),
                backgroundColor: AppColors.acento.withValues(alpha: 0.15),
                side: const BorderSide(color: AppColors.acento),
              ),
            ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(12),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: SegmentedButton<ModoEscaneo>(
              segments: const [
                ButtonSegment(
                  value: ModoEscaneo.asignarBus,
                  label: Text('Al bus'),
                  icon: Icon(Icons.directions_bus_outlined),
                ),
                ButtonSegment(
                  value: ModoEscaneo.entregaRecinto,
                  label: Text('Entrega'),
                  icon: Icon(Icons.upload_outlined),
                ),
                ButtonSegment(
                  value: ModoEscaneo.recogidaBus,
                  label: Text('Recogida'),
                  icon: Icon(Icons.download_outlined),
                ),
              ],
              selected: {_modo},
                onSelectionChanged: (s) => setState(() => _modo = s.first),
              ),
            ),
          ),
          if (_modo == ModoEscaneo.asignarBus)
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 0, 12, 0),
              child: TextField(
                controller: _busCtrl,
                decoration: const InputDecoration(
                  labelText: 'Bus al que carga las maletas',
                  prefixIcon: Icon(Icons.directions_bus),
                  isDense: true,
                ),
              ),
            ),
          const Padding(
            padding: EdgeInsets.symmetric(horizontal: 12),
            child: Text(
              'Los escaneos se guardan localmente primero (sin conexiÃ³n requerida).',
              style: TextStyle(fontSize: 12, color: Colors.grey),
              textAlign: TextAlign.center,
            ),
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

  Future<void> _onDetect(BarcodeCapture capture, dynamic perfil) async {
    if (_procesando || perfil == null) return;
    final codigo = capture.barcodes.firstOrNull?.rawValue;
    if (codigo == null) return;
    if (codigo == _ultimoCodigoEscaneado) return;
    _ultimoCodigoEscaneado = codigo;

    setState(() => _procesando = true);
    await _controller.stop();

    final scanRepo = ref.read(scanRepositoryProvider);
    final locService = ref.read(locationServiceProvider);

    double? lat;
    double? lng;
    try {
      final pos = await locService.obtenerUltimaPosicion();
      if (pos != null) {
        lat = pos.latitude;
        lng = pos.longitude;
      }
    } catch (_) {}

    TipoEventoQR tipo;
    switch (_modo) {
      case ModoEscaneo.asignarBus:
        tipo = TipoEventoQR.asignacionBus;
        break;
      case ModoEscaneo.entregaRecinto:
        tipo = TipoEventoQR.entregaRecinto;
        break;
      case ModoEscaneo.recogidaBus:
        tipo = TipoEventoQR.recogidaBus;
        break;
    }

    // Asocia el escaneo a la ruta activa y, en entregas/recogidas,
    // al recinto pendiente mÃ¡s cercano a la posiciÃ³n actual.
    final ruta = ref.read(rutaActivaProvider).value;
    final rutaId = ruta?.id;
    String? recintoId;
    RecintoParada? recintoCercano;
    if (tipo == TipoEventoQR.entregaRecinto || tipo == TipoEventoQR.recogidaBus) {
      recintoCercano = _recintoPendienteMasCercano(ruta, lat, lng);
      recintoId = recintoCercano?.recintoId;

      // Geocerca: solo se permite escanear cuando el vehÃ­culo estÃ¡
      // realmente en el recinto electoral (como llegar a la puerta).
      if (recintoCercano != null && lat != null && lng != null) {
        final distancia = _haversine(lat, lng, recintoCercano.lat, recintoCercano.lng);
        if (distancia > kRadioEscaneoRecintoMetros) {
          if (!mounted) return;
          await _mostrarDialogo(
            titulo: 'Fuera del recinto',
            esError: true,
            mensaje: 'El recinto mÃ¡s cercano es "${recintoCercano.nombre}" '
                'y estÃ¡ a ${(distancia / 1000).toStringAsFixed(1)} km. '
                'Debe llegar al recinto electoral para escanear la maleta.',
          );
          setState(() => _procesando = false);
          await Future.delayed(const Duration(milliseconds: 800));
          await _controller.start();
          return;
        }
      }
    }

    final resultado = await scanRepo.registrarEscaneo(
      codigoQr: codigo,
      tipoEvento: tipo,
      operadorId: perfil.uid as String,
      operadorNombre: perfil.nombre as String,
      rutaId: rutaId,
      recintoId: recintoId,
      busId: tipo == TipoEventoQR.asignacionBus
          ? (_busCtrl.text.trim().isEmpty ? 'BUS-001' : _busCtrl.text.trim())
          : null,
      lat: lat,
      lng: lng,
    );

    if (resultado.exitoso && tipo == TipoEventoQR.asignacionBus) {
      await Hive.box('smre_config').put('ultimo_bus', _busCtrl.text.trim());
    }

    if (!mounted) return;

    await _mostrarDialogo(
      titulo: resultado.esDuplicado
          ? 'Escaneo duplicado'
          : (resultado.exitoso ? 'Registro local exitoso' : 'Escaneo no permitido'),
      esError: !resultado.exitoso && !resultado.esDuplicado,
      mensaje: resultado.mensaje,
    );

    setState(() => _procesando = false);
    await Future.delayed(const Duration(milliseconds: 800));
    await _controller.start();
  }

  Future<void> _mostrarDialogo({
    required String titulo,
    required String mensaje,
    required bool esError,
  }) {
    return showDialog(
      context: context,
      builder: (context) => AlertDialog(
        icon: Icon(
          esError ? Icons.block_rounded : Icons.check_circle,
          color: esError ? AppColors.alerta : AppColors.enRuta,
          size: 48,
        ),
        title: Text(titulo),
        content: Text(mensaje),
        actions: [
          FilledButton(onPressed: () => Navigator.of(context).pop(), child: const Text('OK')),
        ],
      ),
    );
  }
}

extension _FirstOrNull<T> on List<T> {
  T? get firstOrNull => isEmpty ? null : first;
}

extension _RecintoCercano on _ScanScreenState {
  /// Recinto pendiente (no completado) de la ruta mÃ¡s cercano a la posiciÃ³n.
  RecintoParada? _recintoPendienteMasCercano(RutaModel? ruta, double? lat, double? lng) {
    if (ruta == null || lat == null || lng == null) return null;
    final pendientes = ruta.recintos.where((r) => !r.completado).toList();
    if (pendientes.isEmpty) return null;

    RecintoParada? masCercano;
    double minDist = double.infinity;
    for (final r in pendientes) {
      final d = _haversine(lat, lng, r.lat, r.lng);
      if (d < minDist) {
        minDist = d;
        masCercano = r;
      }
    }
    return masCercano;
  }

  double _haversine(double lat1, double lng1, double lat2, double lng2) {
    const r = 6371000.0;
    final dLat = _toRad(lat2 - lat1);
    final dLng = _toRad(lng2 - lng1);
    final a = math.sin(dLat / 2) * math.sin(dLat / 2) +
        math.cos(_toRad(lat1)) * math.cos(_toRad(lat2)) * math.sin(dLng / 2) * math.sin(dLng / 2);
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a));
  }

  double _toRad(double deg) => deg * math.pi / 180;
}
