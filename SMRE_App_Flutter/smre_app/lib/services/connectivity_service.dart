import 'dart:async';
import 'package:connectivity_plus/connectivity_plus.dart';

/// Envuelve connectivity_plus y expone un stream simple `bool` (en línea / sin conexión),
/// que es lo único que el resto de la app necesita saber.
class ConnectivityService {
  final _controller = StreamController<bool>.broadcast();
  bool _enLinea = true;
  StreamSubscription<List<ConnectivityResult>>? _sub;

  bool get enLinea => _enLinea;
  Stream<bool> get cambios => _controller.stream;

  Future<void> iniciar() async {
    final estadoInicial = await Connectivity().checkConnectivity();
    _actualizar(estadoInicial);
    _sub = Connectivity().onConnectivityChanged.listen(_actualizar);
  }

  void _actualizar(List<ConnectivityResult> resultados) {
    final nuevoEstado = resultados.any((r) => r != ConnectivityResult.none);
    if (nuevoEstado != _enLinea) {
      _enLinea = nuevoEstado;
      _controller.add(_enLinea);
    }
  }

  void dispose() {
    _sub?.cancel();
    _controller.close();
  }
}
