import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:google_maps_flutter/google_maps_flutter.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/ui_kit.dart';

/// Selector de ubicación en el mapa: el administrador toca el mapa para
/// colocar el pin del recinto electoral y confirma. Devuelve un LatLng.
class MapaSelectorScreen extends StatefulWidget {
  final LatLng? inicial;
  const MapaSelectorScreen({super.key, this.inicial});

  @override
  State<MapaSelectorScreen> createState() => _MapaSelectorScreenState();
}

class _MapaSelectorScreenState extends State<MapaSelectorScreen> {
  LatLng? _pin;
  GoogleMapController? _controller;

  @override
  void initState() {
    super.initState();
    _pin = widget.inicial;
  }

  @override
  Widget build(BuildContext context) {
    final centro = _pin ?? const LatLng(-17.3895, -66.1568);

    return Scaffold(
      appBar: GradienteHeader(
        titulo: 'Seleccionar ubicación del recinto',
        leading: IconButton(
          icon: const Icon(Icons.arrow_back),
          onPressed: () => Navigator.pop(context),
        ),
      ),
      body: Stack(
        children: [
          GoogleMap(
            initialCameraPosition: CameraPosition(target: centro, zoom: 14),
            myLocationEnabled: true,
            myLocationButtonEnabled: false,
            zoomControlsEnabled: false,
            onMapCreated: (c) => _controller = c,
            onTap: (latLng) => setState(() => _pin = latLng),
            markers: {
              if (_pin != null)
                Marker(
                  markerId: const MarkerId('pin_recinto'),
                  position: _pin!,
                  draggable: true,
                  onDragEnd: (p) => setState(() => _pin = p),
                  infoWindow: const InfoWindow(title: 'Ubicación del recinto'),
                ),
            },
          ),
          // Instrucción flotante.
          Positioned(
            top: 12,
            left: 16,
            right: 16,
            child: Tarjeta3D(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
              child: Row(
                children: [
                  const Icon(Icons.touch_app_rounded, size: 18, color: AppColors.acento),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Toque el mapa para colocar el pin del recinto. Puede arrastrarlo para ajustar.',
                      style: TextStyle(fontSize: 12, color: Colors.grey.shade800, fontWeight: FontWeight.w600),
                    ),
                  ),
                ],
              ),
            ),
          ),
          // Panel inferior de confirmación.
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            child: Container(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 20),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: const BorderRadius.vertical(top: Radius.circular(22)),
                boxShadow: [
                  BoxShadow(
                    color: Colors.black.withValues(alpha: 0.15),
                    blurRadius: 20,
                    offset: const Offset(0, -6),
                  ),
                ],
              ),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (_pin != null)
                    Text(
                      'Lat ${_pin!.latitude.toStringAsFixed(6)} · Lng ${_pin!.longitude.toStringAsFixed(6)}',
                      style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                    )
                  else
                    Text(
                      'Aún no ha seleccionado una ubicación',
                      style: TextStyle(color: Colors.grey.shade600, fontSize: 13),
                    ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: _irAMiUbicacion,
                          icon: const Icon(Icons.my_location, size: 18),
                          label: const Text('Mi ubicación', style: TextStyle(fontSize: 13)),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        flex: 2,
                        child: BotonGradiente(
                          texto: 'Confirmar ubicación',
                          icono: Icons.check_rounded,
                          onPressed: _pin == null ? null : () => Navigator.pop(context, _pin),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _irAMiUbicacion() async {
    try {
      final pos = await Geolocator.getLastKnownPosition() ?? await Geolocator.getCurrentPosition();
      final p = LatLng(pos.latitude, pos.longitude);
      await _controller?.animateCamera(CameraUpdate.newLatLngZoom(p, 16));
      setState(() => _pin = p);
    } catch (_) {}
  }
}
