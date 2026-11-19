import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'package:uuid/uuid.dart';

import '../data/local_db.dart';
import '../models/punto_gps.dart';
import 'api_service.dart';

/// Captura GPS cada ~0.3 s, guarda en SQLite y sincroniza con el backend.
class GpsTracker extends ChangeNotifier {
  GpsTracker();

  String baseUrl = 'http://10.0.2.2:3000';
  String choferId = '';
  String? rutaId;

  final _uuid = const Uuid();
  StreamSubscription<Position>? _sub;
  Timer? _syncTimer;
  bool _activo = false;

  // Estado observable
  bool get activo => _activo;
  int capturados = 0;
  int enviados = 0;
  int pendientes = 0;
  String? error;
  Position? ultima;

  Future<void> iniciar({
    required String baseUrl,
    required String choferId,
    String? rutaId,
  }) async {
    if (_activo) return;
    this.baseUrl = baseUrl;
    this.choferId = choferId;
    this.rutaId = rutaId;
    error = null;

    final permisoOk = await _asegurarPermiso();
    if (!permisoOk) {
      error = 'Permiso de ubicación denegado';
      notifyListeners();
      return;
    }

    final LocationSettings settings = Platform.isAndroid
        ? AndroidSettings(
            accuracy: LocationAccuracy.best,
            distanceFilter: 0,
            intervalDuration: const Duration(milliseconds: 300),
            foregroundNotificationConfig: const ForegroundNotificationConfig(
              notificationTitle: 'SMRE - Rastreo activo',
              notificationText: 'Enviando ubicación en tiempo real',
              enableWakeLock: true,
              setOngoing: true,
            ),
          )
        : AppleSettings(
            accuracy: LocationAccuracy.best,
            distanceFilter: 0,
            allowBackgroundLocationUpdates: true,
            showBackgroundLocationIndicator: true,
          );

    _sub = Geolocator.getPositionStream(locationSettings: settings).listen(
      _onPosition,
      onError: (Object e) {
        error = 'GPS: $e';
        notifyListeners();
      },
    );

    _syncTimer = Timer.periodic(const Duration(seconds: 8), (_) => flush());

    _activo = true;
    await cargarEstado();
    notifyListeners();
  }

  Future<bool> _asegurarPermiso() async {
    final servicioActivo = await Geolocator.isLocationServiceEnabled();
    if (!servicioActivo) {
      await Geolocator.openLocationSettings();
    }
    var permiso = await Geolocator.checkPermission();
    if (permiso == LocationPermission.denied) {
      permiso = await Geolocator.requestPermission();
    }
    if (permiso == LocationPermission.deniedForever) return false;
    return permiso != LocationPermission.denied;
  }

  Future<void> _onPosition(Position pos) async {
    ultima = pos;
    final punto = PuntoGps(
      eventId: _uuid.v4(),
      choferId: choferId,
      rutaId: rutaId,
      latitud: pos.latitude,
      longitud: pos.longitude,
      velocidadKmh: pos.speed < 0 ? 0 : pos.speed * 3.6,
      precisionMetros: pos.accuracy,
      conectado: true,
      timestampEvento: pos.timestamp,
    );

    // 1) Guardar local SIEMPRE (offline-first)
    await LocalDb.instance.insertar(punto);
    capturados++;
    notifyListeners();

    // 2) Intentar enviar en tiempo real
    final ok = await ApiService(baseUrl).enviarPunto(punto);
    if (ok) {
      await LocalDb.instance.marcarEnviado(punto.eventId);
      enviados++;
    }
    pendientes = await LocalDb.instance.contarPendientes();
    notifyListeners();
  }

  /// Reintenta subir todos los puntos pendientes (offline → online)
  Future<void> flush() async {
    if (!_activo) return;
    final lote = await LocalDb.instance.pendientes();
    if (lote.isEmpty) {
      pendientes = 0;
      notifyListeners();
      return;
    }
    final ok = await ApiService(baseUrl).enviarLote(lote);
    if (ok) {
      for (final p in lote) {
        await LocalDb.instance.marcarEnviado(p.eventId);
      }
      enviados += lote.length;
    }
    pendientes = await LocalDb.instance.contarPendientes();
    notifyListeners();
  }

  Future<void> detener() async {
    await _sub?.cancel();
    _sub = null;
    _syncTimer?.cancel();
    _syncTimer = null;
    _activo = false;
    notifyListeners();
  }

  Future<void> cargarEstado() async {
    capturados = await LocalDb.instance.contarTotal();
    pendientes = await LocalDb.instance.contarPendientes();
    notifyListeners();
  }

  @override
  void dispose() {
    _sub?.cancel();
    _syncTimer?.cancel();
    super.dispose();
  }
}
