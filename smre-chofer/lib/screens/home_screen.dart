import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:uuid/uuid.dart';

import '../services/auth_service.dart';
import '../services/gps_tracker.dart';
import 'maletas_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  final _tracker = GpsTracker();
  final _auth = AuthService.instance;

  final _servidorCtrl = TextEditingController(text: 'http://10.0.2.2:3000');
  final _keycloakCtrl = TextEditingController(text: 'http://10.0.2.2:8080');
  final _choferCtrl = TextEditingController();
  final _rutaCtrl = TextEditingController();
  final _usuarioCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();

  final _uuid = const Uuid();

  bool _cargando = true;
  bool _autenticando = false;
  String? _errorLogin;
  bool _verPassword = false;

  @override
  void initState() {
    super.initState();
    _cargarPrefs();
  }

  Future<void> _cargarPrefs() async {
    final prefs = await SharedPreferences.getInstance();
    String? chofer = prefs.getString('choferId');
    if (chofer == null || chofer.isEmpty) {
      chofer = _uuid.v4();
      await prefs.setString('choferId', chofer);
    }
    final servidor = prefs.getString('servidor') ?? 'http://10.0.2.2:3000';
    final ruta = prefs.getString('rutaId') ?? '';
    final keycloak = prefs.getString('keycloakUrl') ?? 'http://10.0.2.2:8080';
    final usuario = prefs.getString('usuario') ?? '';

    // Recupera los tokens cifrados de una sesión previa.
    await _auth.cargarSesion();

    if (!mounted) return;
    setState(() {
      _choferCtrl.text = chofer!;
      _servidorCtrl.text = servidor;
      _rutaCtrl.text = ruta;
      _keycloakCtrl.text = keycloak;
      _usuarioCtrl.text = usuario;
      _cargando = false;
    });
    await _tracker.cargarEstado();
  }

  Future<void> _guardarPrefs() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('servidor', _servidorCtrl.text.trim());
    await prefs.setString('rutaId', _rutaCtrl.text.trim());
    await prefs.setString('choferId', _choferCtrl.text.trim());
    await prefs.setString('keycloakUrl', _keycloakCtrl.text.trim());
    await prefs.setString('usuario', _usuarioCtrl.text.trim());
  }

  Future<void> _login() async {
    final usuario = _usuarioCtrl.text.trim();
    final password = _passwordCtrl.text;
    if (usuario.isEmpty || password.isEmpty) {
      setState(() => _errorLogin = 'Ingresa usuario y contraseña.');
      return;
    }
    setState(() {
      _autenticando = true;
      _errorLogin = null;
    });
    try {
      await _auth.login(
        keycloakUrl: _keycloakCtrl.text.trim(),
        username: usuario,
        password: password,
      );
      await _guardarPrefs();
      if (!mounted) return;
      setState(() {
        _autenticando = false;
        _passwordCtrl.clear();
      });
      _snack('Sesión iniciada como $usuario');
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _autenticando = false;
        _errorLogin = e.toString().replaceFirst('Exception: ', '');
      });
    }
  }

  Future<void> _logout() async {
    if (_tracker.activo) {
      await _tracker.detener();
    }
    await _auth.logout();
    if (!mounted) return;
    setState(() {});
    _snack('Sesión cerrada');
  }

  Future<void> _iniciar() async {
    if (!_auth.autenticado) {
      _snack('Debes iniciar sesión antes de rastrear.');
      return;
    }
    await _guardarPrefs();
    await _tracker.iniciar(
      baseUrl: _servidorCtrl.text.trim(),
      choferId: _choferCtrl.text.trim(),
      rutaId: _rutaCtrl.text.trim().isEmpty ? null : _rutaCtrl.text.trim(),
    );
  }

  Future<void> _detener() async {
    await _tracker.detener();
  }

  void _abrirMaletas() {
    if (!_auth.autenticado) {
      _snack('Inicia sesión para registrar maletas electorales.');
      return;
    }
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => MaletasScreen(baseUrl: _servidorCtrl.text.trim()),
      ),
    );
  }

  void _snack(String mensaje) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(mensaje)),
    );
  }

  @override
  void dispose() {
    _tracker.dispose();
    _servidorCtrl.dispose();
    _keycloakCtrl.dispose();
    _choferCtrl.dispose();
    _rutaCtrl.dispose();
    _usuarioCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('SMRE · Chofer'),
        backgroundColor: const Color(0xFF1A237E),
        foregroundColor: Colors.white,
        actions: [
          if (_auth.autenticado)
            IconButton(
              tooltip: 'Maletas electorales (QR)',
              onPressed: _abrirMaletas,
              icon: const Icon(Icons.qr_code_scanner),
            ),
          if (_auth.autenticado)
            IconButton(
              tooltip: 'Cerrar sesión',
              onPressed: _logout,
              icon: const Icon(Icons.logout),
            ),
        ],
      ),
      body: _cargando
          ? const Center(child: CircularProgressIndicator())
          : ListenableBuilder(
              listenable: _tracker,
              builder: (context, _) {
                return ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    _tarjetaSesion(),
                    const SizedBox(height: 16),
                    _campo('Servidor (API)', _servidorCtrl,
                        hint: 'http://10.0.2.2:3000'),
                    const SizedBox(height: 12),
                    _campo('ID del chofer (UUID)', _choferCtrl, enabled: false),
                    const SizedBox(height: 12),
                    _campo('ID de ruta (opcional)', _rutaCtrl,
                        hint: 'UUID de la ruta asignada'),
                    const SizedBox(height: 20),
                    _botonesRastreo(),
                    const SizedBox(height: 20),
                    _tarjetaEstado(),
                    const SizedBox(height: 12),
                    OutlinedButton.icon(
                      onPressed:
                          _tracker.activo ? () => _tracker.flush() : null,
                      icon: const Icon(Icons.sync),
                      label: const Text('Sincronizar pendientes ahora'),
                    ),
                    const SizedBox(height: 12),
                    OutlinedButton.icon(
                      onPressed: _abrirMaletas,
                      icon: const Icon(Icons.qr_code_scanner),
                      label: const Text('Maletas electorales · escanear QR'),
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(vertical: 13),
                      ),
                    ),
                  ],
                );
              },
            ),
    );
  }

  Widget _tarjetaSesion() {
    if (_auth.autenticado) {
      final roles = _auth.roles
          .where((r) => r == 'monitor' || r == 'admin')
          .toList();
      return Card(
        color: const Color(0xFFE8F5E9),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Icon(Icons.verified_user, color: Color(0xFF2E7D32)),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Sesión activa: ${_auth.usuario ?? 'chofer'}',
                      style: const TextStyle(
                          fontWeight: FontWeight.bold, fontSize: 16),
                    ),
                  ),
                ],
              ),
              if (roles.isNotEmpty) ...[
                const SizedBox(height: 6),
                Text(
                  'Roles: ${roles.join(', ')}',
                  style: const TextStyle(color: Colors.black54),
                ),
              ],
              const SizedBox(height: 4),
              Text(
                'Keycloak: ${_auth.keycloakUrl} · cliente ${_auth.clientId}',
                style: const TextStyle(color: Colors.black45, fontSize: 12),
              ),
            ],
          ),
        ),
      );
    }

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(Icons.lock_outline, color: Color(0xFF1A237E)),
                const SizedBox(width: 8),
                const Text(
                  'Inicio de sesión (Keycloak)',
                  style: TextStyle(fontWeight: FontWeight.bold, fontSize: 16),
                ),
              ],
            ),
            const SizedBox(height: 4),
            const Text(
              'Autentícate con tu usuario institucional para habilitar el rastreo.',
              style: TextStyle(color: Colors.black54, fontSize: 13),
            ),
            const SizedBox(height: 14),
            _campo('URL de Keycloak', _keycloakCtrl,
                hint: 'http://10.0.2.2:8080'),
            const SizedBox(height: 12),
            _campo('Usuario', _usuarioCtrl, hint: 'monitor'),
            const SizedBox(height: 12),
            TextField(
              controller: _passwordCtrl,
              obscureText: !_verPassword,
              enabled: !_autenticando,
              onSubmitted: (_) => _autenticando ? null : _login(),
              decoration: InputDecoration(
                labelText: 'Contraseña',
                border: const OutlineInputBorder(),
                isDense: true,
                suffixIcon: IconButton(
                  tooltip: _verPassword ? 'Ocultar' : 'Mostrar',
                  icon: Icon(
                    _verPassword ? Icons.visibility_off : Icons.visibility,
                  ),
                  onPressed: () =>
                      setState(() => _verPassword = !_verPassword),
                ),
              ),
            ),
            if (_errorLogin != null) ...[
              const SizedBox(height: 12),
              Text(
                _errorLogin!,
                style: const TextStyle(color: Color(0xFFC62828), fontSize: 13),
              ),
            ],
            const SizedBox(height: 16),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                onPressed: _autenticando ? null : _login,
                icon: _autenticando
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : const Icon(Icons.login),
                label: Text(
                    _autenticando ? 'Autenticando…' : 'Iniciar sesión'),
                style: FilledButton.styleFrom(
                  backgroundColor: const Color(0xFF1A237E),
                  padding: const EdgeInsets.symmetric(vertical: 14),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _botonesRastreo() {
    final autenticado = _auth.autenticado;
    return Row(
      children: [
        Expanded(
          child: FilledButton.icon(
            onPressed:
                (_tracker.activo || !autenticado) ? null : _iniciar,
            icon: const Icon(Icons.play_arrow),
            label: const Text('Iniciar rastreo'),
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFF2E7D32),
              padding: const EdgeInsets.symmetric(vertical: 14),
            ),
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: FilledButton.icon(
            onPressed: _tracker.activo ? _detener : null,
            icon: const Icon(Icons.stop),
            label: const Text('Detener'),
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFC62828),
              padding: const EdgeInsets.symmetric(vertical: 14),
            ),
          ),
        ),
      ],
    );
  }

  Widget _tarjetaEstado() {
    final t = _tracker;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(
                  t.activo ? Icons.gps_fixed : Icons.gps_off,
                  color: t.activo ? const Color(0xFF2E7D32) : Colors.grey,
                ),
                const SizedBox(width: 8),
                Text(
                  t.activo ? 'Rastreo ACTIVO' : 'Rastreo detenido',
                  style: const TextStyle(
                      fontWeight: FontWeight.bold, fontSize: 16),
                ),
              ],
            ),
            const Divider(height: 24),
            _fila('Puntos capturados', '${t.capturados}'),
            _fila('Enviados', '${t.enviados}'),
            _fila('Pendientes (offline)', '${t.pendientes}'),
            if (t.ultima != null) ...[
              const Divider(height: 24),
              _fila(
                'Última posición',
                '${t.ultima!.latitude.toStringAsFixed(5)}, '
                    '${t.ultima!.longitude.toStringAsFixed(5)}',
              ),
              _fila(
                'Velocidad',
                '${(t.ultima!.speed < 0 ? 0 : t.ultima!.speed * 3.6).toStringAsFixed(1)} km/h',
              ),
              _fila(
                'Precisión',
                '${t.ultima!.accuracy.toStringAsFixed(1)} m',
              ),
            ],
            if (t.error != null) ...[
              const SizedBox(height: 12),
              Text(
                t.error!,
                style: const TextStyle(color: Color(0xFFC62828)),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _campo(String label, TextEditingController ctrl,
      {String? hint, bool enabled = true}) {
    return TextField(
      controller: ctrl,
      enabled: enabled,
      decoration: InputDecoration(
        labelText: label,
        hintText: hint,
        border: const OutlineInputBorder(),
        isDense: true,
      ),
    );
  }

  Widget _fila(String label, String valor) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(label, style: const TextStyle(color: Colors.black54)),
          Text(valor, style: const TextStyle(fontWeight: FontWeight.w600)),
        ],
      ),
    );
  }
}
