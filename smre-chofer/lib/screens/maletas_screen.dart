import 'dart:io';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:image_picker/image_picker.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../services/api_service.dart';

/// Escaneo del QR firmado de una maleta electoral y registro de los hitos
/// de trazabilidad (entrega, recojo, verificación) con acta fotográfica.
class MaletasScreen extends StatefulWidget {
  const MaletasScreen({super.key, required this.baseUrl});

  final String baseUrl;

  @override
  State<MaletasScreen> createState() => _MaletasScreenState();
}

class _MaletasScreenState extends State<MaletasScreen> {
  static const _azul = Color(0xFF1A237E);
  static const _verde = Color(0xFF2E7D32);

  final _scanner = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
    formats: const [BarcodeFormat.qrCode],
  );
  final _obsCtrl = TextEditingController();
  final _manualCtrl = TextEditingController();

  late final ApiService _api = ApiService(widget.baseUrl);

  bool _procesando = false;
  bool _registrando = false;
  bool _linterna = false;
  String? _error;
  String? _aviso;

  Map<String, dynamic>? _resultado;
  String _tipo = 'entrega';
  XFile? _foto;
  Position? _posicion;

  @override
  void initState() {
    super.initState();
    _actualizarUbicacion();
  }

  @override
  void dispose() {
    _scanner.dispose();
    _obsCtrl.dispose();
    _manualCtrl.dispose();
    super.dispose();
  }

  Future<Position?> _actualizarUbicacion() async {
    try {
      final permiso = await Geolocator.checkPermission();
      if (permiso == LocationPermission.denied) {
        await Geolocator.requestPermission();
      }
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 8),
        ),
      );
      if (mounted) setState(() => _posicion = pos);
      return pos;
    } catch (_) {
      return _posicion;
    }
  }

  Future<void> _validar(String payload) async {
    final limpio = payload.trim();
    if (limpio.isEmpty || _procesando) return;

    setState(() {
      _procesando = true;
      _error = null;
      _aviso = null;
    });

    final pos = await _actualizarUbicacion();
    final r = await _api.validarQr(
      limpio,
      latitud: pos?.latitude,
      longitud: pos?.longitude,
    );

    if (!mounted) return;

    if (r == null) {
      setState(() {
        _procesando = false;
        _error = 'Sin conexión con el servidor. Verifica la red e intenta de nuevo.';
      });
      return;
    }

    final status = r['statusCode'];
    if (status is int && status >= 400) {
      setState(() {
        _procesando = false;
        _error = (r['message'] ?? 'QR no válido').toString();
      });
      return;
    }
    if (r['error'] != null) {
      setState(() {
        _procesando = false;
        _error = r['error'].toString();
      });
      return;
    }

    final maleta = r['maleta'] as Map<String, dynamic>?;
    if (maleta == null) {
      setState(() {
        _procesando = false;
        _error = 'Respuesta inesperada del servidor.';
      });
      return;
    }

    await _scanner.stop();
    if (!mounted) return;
    setState(() {
      _procesando = false;
      _resultado = r;
      _tipo = (r['siguienteEvento'] ?? 'observacion').toString();
      _manualCtrl.clear();
    });
  }

  Future<void> _tomarFoto() async {
    try {
      final img = await ImagePicker().pickImage(
        source: ImageSource.camera,
        maxWidth: 1800,
        imageQuality: 82,
      );
      if (img != null && mounted) setState(() => _foto = img);
    } catch (e) {
      if (mounted) setState(() => _error = 'No se pudo abrir la cámara: $e');
    }
  }

  Future<void> _registrar() async {
    final maleta = _resultado?['maleta'] as Map<String, dynamic>?;
    if (maleta == null) return;

    setState(() {
      _registrando = true;
      _error = null;
      _aviso = null;
    });

    final pos = await _actualizarUbicacion();
    final r = await _api.registrarEventoMaleta(
      maleta['codigo_qr'].toString(),
      tipo: _tipo,
      latitud: pos?.latitude,
      longitud: pos?.longitude,
      recintoCodigo: maleta['recinto_codigo']?.toString(),
      observaciones: _obsCtrl.text,
      fotoPath: _foto?.path,
    );

    if (!mounted) return;

    if (r == null) {
      setState(() {
        _registrando = false;
        _error = 'Sin conexión con el servidor.';
      });
      return;
    }
    final status = r['statusCode'];
    if (status is int && status >= 400) {
      setState(() {
        _registrando = false;
        _error = (r['message'] ?? 'No se pudo registrar el evento').toString();
      });
      return;
    }
    if (r['error'] != null) {
      setState(() {
        _registrando = false;
        _error = r['error'].toString();
      });
      return;
    }

    setState(() {
      _registrando = false;
      _resultado = {
        'valido': true,
        'codigo': r['codigo_qr'],
        'maleta': r,
        'siguienteEvento': r['siguienteEvento'],
        'mensaje': r['siguienteEvento'] == null
            ? 'Maleta verificada; no quedan eventos pendientes.'
            : 'Evento registrado. Corresponde: ${r['siguienteEvento']}.',
      };
      _tipo = (r['siguienteEvento'] ?? 'observacion').toString();
      _obsCtrl.clear();
      _foto = null;
      _aviso = r['advertencia']?.toString() ??
          'Evento registrado. Estado actual: ${r['estado']}.';
    });
  }

  Future<void> _escanearOtra() async {
    setState(() {
      _resultado = null;
      _error = null;
      _aviso = null;
      _foto = null;
      _obsCtrl.clear();
    });
    await _scanner.start();
  }

  void _alternarLinterna() {
    _scanner.toggleTorch();
    setState(() => _linterna = !_linterna);
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Maletas electorales'),
        backgroundColor: _azul,
        foregroundColor: Colors.white,
        actions: [
          if (_resultado == null)
            IconButton(
              tooltip: _linterna ? 'Apagar linterna' : 'Encender linterna',
              onPressed: _alternarLinterna,
              icon: Icon(_linterna ? Icons.flash_on : Icons.flash_off),
            ),
        ],
      ),
      body: _resultado == null ? _vistaEscaner() : _vistaDetalle(),
    );
  }

  Widget _vistaEscaner() {
    return Column(
      children: [
        Expanded(
          child: Stack(
            fit: StackFit.expand,
            children: [
              MobileScanner(
                controller: _scanner,
                onDetect: (capture) {
                  if (capture.barcodes.isEmpty) return;
                  final raw = capture.barcodes.first.rawValue;
                  if (raw != null) _validar(raw);
                },
                errorBuilder: (context, error) => Container(
                  color: Colors.black87,
                  alignment: Alignment.center,
                  padding: const EdgeInsets.all(24),
                  child: Text(
                    'No se pudo iniciar la cámara.\n$error',
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: Colors.white70),
                  ),
                ),
              ),
              // Marco guía
              IgnorePointer(
                child: Center(
                  child: Container(
                    width: 240,
                    height: 240,
                    decoration: BoxDecoration(
                      border: Border.all(color: Colors.white, width: 3),
                      borderRadius: BorderRadius.circular(18),
                    ),
                  ),
                ),
              ),
              Positioned(
                top: 16,
                left: 16,
                right: 16,
                child: Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                  decoration: BoxDecoration(
                    color: Colors.black54,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const Text(
                    'Apunta la cámara al QR impreso de la maleta',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Colors.white, fontSize: 13),
                  ),
                ),
              ),
              if (_procesando)
                Container(
                  color: Colors.black45,
                  alignment: Alignment.center,
                  child: const CircularProgressIndicator(color: Colors.white),
                ),
            ],
          ),
        ),
        SafeArea(
          top: false,
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Text(
                      _error!,
                      style: const TextStyle(
                          color: Color(0xFFC62828), fontSize: 13),
                    ),
                  ),
                TextField(
                  controller: _manualCtrl,
                  decoration: InputDecoration(
                    labelText: 'Código QR manual (respaldo)',
                    hintText: 'SMRE1|SMRE-MAL-2026-XXXX|firma',
                    border: const OutlineInputBorder(),
                    isDense: true,
                    suffixIcon: IconButton(
                      tooltip: 'Validar',
                      icon: const Icon(Icons.check_circle_outline),
                      onPressed: () => _validar(_manualCtrl.text),
                    ),
                  ),
                  onSubmitted: _validar,
                ),
                const SizedBox(height: 8),
                const Text(
                  'El QR está firmado con HMAC-SHA256: si fue alterado, el '
                  'sistema lo rechaza.',
                  style: TextStyle(color: Colors.black45, fontSize: 11.5),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _vistaDetalle() {
    final maleta = _resultado!['maleta'] as Map<String, dynamic>;
    final estado = (maleta['estado'] ?? '—').toString();
    final siguiente = _resultado!['siguienteEvento']?.toString();
    final distancia = _resultado!['distanciaRecintoMetros'];
    final dentro = _resultado!['dentroDelRecinto'];

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(Icons.inventory_2, color: _azul),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        maleta['codigo_qr'].toString(),
                        style: const TextStyle(
                            fontWeight: FontWeight.bold, fontSize: 16),
                      ),
                    ),
                    _chipEstado(estado),
                  ],
                ),
                const Divider(height: 22),
                _fila('Recinto', maleta['recinto_nombre']?.toString() ?? '—'),
                _fila('Código', maleta['recinto_codigo']?.toString() ?? '—'),
                _fila('Dirección',
                    maleta['recinto_direccion']?.toString() ?? '—'),
                if (distancia != null)
                  _fila(
                    'Distancia al recinto',
                    '$distancia m ${dentro == true ? '· dentro' : '· fuera'}',
                  ),
                if (siguiente != null)
                  _fila('Siguiente paso', siguiente),
              ],
            ),
          ),
        ),
        if (_aviso != null)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Text(
              _aviso!,
              style: const TextStyle(color: _verde, fontSize: 13),
            ),
          ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Text(
              _error!,
              style: const TextStyle(color: Color(0xFFC62828), fontSize: 13),
            ),
          ),
        const SizedBox(height: 12),
        if (siguiente != null)
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Registrar hito de trazabilidad',
                    style:
                        TextStyle(fontWeight: FontWeight.bold, fontSize: 15),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    key: ValueKey(_tipo),
                    initialValue: _tipo,
                    decoration: const InputDecoration(
                      labelText: 'Tipo de evento',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                    items: const [
                      DropdownMenuItem(
                          value: 'entrega', child: Text('Entrega en el recinto')),
                      DropdownMenuItem(
                          value: 'recojo', child: Text('Recojo de la maleta')),
                      DropdownMenuItem(
                          value: 'verificacion',
                          child: Text('Verificación en el CDL')),
                      DropdownMenuItem(
                          value: 'observacion', child: Text('Observación')),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _tipo = v);
                    },
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _obsCtrl,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      labelText: 'Observaciones (opcional)',
                      border: OutlineInputBorder(),
                      isDense: true,
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      OutlinedButton.icon(
                        onPressed: _tomarFoto,
                        icon: const Icon(Icons.photo_camera),
                        label: Text(
                            _foto == null ? 'Tomar acta' : 'Cambiar acta'),
                      ),
                      const SizedBox(width: 10),
                      if (_foto != null)
                        const Icon(Icons.check_circle, color: _verde),
                    ],
                  ),
                  if (_foto != null) ...[
                    const SizedBox(height: 8),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(8),
                      child: Image.file(
                        File(_foto!.path),
                        height: 120,
                        fit: BoxFit.cover,
                      ),
                    ),
                  ],
                  const SizedBox(height: 12),
                  Text(
                    _posicion == null
                        ? 'Ubicación: no disponible'
                        : 'Ubicación: ${_posicion!.latitude.toStringAsFixed(5)}, '
                            '${_posicion!.longitude.toStringAsFixed(5)} '
                            '(±${_posicion!.accuracy.toStringAsFixed(0)} m)',
                    style: const TextStyle(
                        color: Colors.black54, fontSize: 12),
                  ),
                  const SizedBox(height: 14),
                  FilledButton.icon(
                    onPressed: _registrando ? null : _registrar,
                    icon: _registrando
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : const Icon(Icons.save),
                    label: Text(
                        _registrando ? 'Registrando…' : 'Registrar $_tipo'),
                    style: FilledButton.styleFrom(
                      backgroundColor: _azul,
                      padding: const EdgeInsets.symmetric(vertical: 14),
                    ),
                  ),
                ],
              ),
            ),
          ),
        const SizedBox(height: 12),
        OutlinedButton.icon(
          onPressed: _escanearOtra,
          icon: const Icon(Icons.qr_code_scanner),
          label: const Text('Escanear otra maleta'),
          style: OutlinedButton.styleFrom(
            padding: const EdgeInsets.symmetric(vertical: 13),
          ),
        ),
      ],
    );
  }

  Widget _chipEstado(String estado) {
    const colores = {
      'armada': Color(0xFF6A1B9A),
      'entregada': Color(0xFF1565C0),
      'recogida': Color(0xFFEF6C00),
      'verificada': Color(0xFF2E7D32),
    };
    final c = colores[estado] ?? Colors.blueGrey;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: c.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Text(
        estado.toUpperCase(),
        style:
            TextStyle(color: c, fontWeight: FontWeight.bold, fontSize: 11),
      ),
    );
  }

  Widget _fila(String label, String valor) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 140,
            child: Text(label,
                style: const TextStyle(color: Colors.black54, fontSize: 13)),
          ),
          Expanded(
            child: Text(valor,
                style: const TextStyle(
                    fontWeight: FontWeight.w600, fontSize: 13)),
          ),
        ],
      ),
    );
  }
}
