import 'dart:convert';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

/// Gestión de sesión OIDC contra Keycloak (cliente público `smre-mobile`).
///
/// Usa el Direct Access Grant (Resource Owner Password Credentials) para que
/// el chofer pueda autenticarse desde la app sin navegador. Los tokens se
/// guardan cifrados con flutter_secure_storage y se renuevan automáticamente
/// con el refresh_token antes de cada envío al backend.
class AuthService {
  AuthService._();
  static final AuthService instance = AuthService._();

  static const _storage = FlutterSecureStorage();
  static const _kAccess = 'auth_access_token';
  static const _kRefresh = 'auth_refresh_token';
  static const _kExpira = 'auth_expira';
  static const _kUsuario = 'auth_usuario';
  static const _kRoles = 'auth_roles';
  static const _kKeycloak = 'auth_keycloak_url';
  static const _kRealm = 'auth_realm';
  static const _kClient = 'auth_client_id';

  String? _accessToken;
  String? _refreshToken;
  DateTime? _expira;
  String? usuario;
  List<String> roles = const [];

  String keycloakUrl = 'http://10.0.2.2:8080';
  String realm = 'smre';
  String clientId = 'smre-mobile';

  bool get autenticado {
    final exp = _expira;
    return _accessToken != null &&
        exp != null &&
        exp.isAfter(DateTime.now().add(const Duration(seconds: 30)));
  }

  String? get accessToken => _accessToken;

  String _base(String url) {
    var u = url.trim();
    if (u.endsWith('/')) u = u.substring(0, u.length - 1);
    return u;
  }

  /// Recupera la sesión cifrada al abrir la app.
  Future<void> cargarSesion() async {
    _accessToken = await _storage.read(key: _kAccess);
    _refreshToken = await _storage.read(key: _kRefresh);
    final exp = await _storage.read(key: _kExpira);
    _expira = exp == null ? null : DateTime.tryParse(exp);
    usuario = await _storage.read(key: _kUsuario);
    final rolesRaw = await _storage.read(key: _kRoles);
    roles = rolesRaw == null ? const [] : rolesRaw.split(',');
    keycloakUrl = await _storage.read(key: _kKeycloak) ?? keycloakUrl;
    realm = await _storage.read(key: _kRealm) ?? realm;
    clientId = await _storage.read(key: _kClient) ?? clientId;
  }

  /// Inicia sesión con usuario y contraseña contra el realm de Keycloak.
  Future<void> login({
    required String keycloakUrl,
    required String username,
    required String password,
    String realm = 'smre',
    String clientId = 'smre-mobile',
  }) async {
    this.keycloakUrl = _base(keycloakUrl);
    this.realm = realm;
    this.clientId = clientId;

    final uri = Uri.parse(
      '${this.keycloakUrl}/realms/$realm/protocol/openid-connect/token',
    );

    final resp = await http
        .post(
          uri,
          headers: {'Content-Type': 'application/x-www-form-urlencoded'},
          body: {
            'grant_type': 'password',
            'client_id': clientId,
            'username': username.trim(),
            'password': password,
            'scope': 'openid profile email',
          },
        )
        .timeout(const Duration(seconds: 20));

    if (resp.statusCode != 200) {
      String mensaje = 'No se pudo iniciar sesión (HTTP ${resp.statusCode})';
      try {
        final data = jsonDecode(resp.body) as Map<String, dynamic>;
        final detalle = data['error_description'] ?? data['error'];
        if (detalle != null) mensaje = detalle.toString();
      } catch (_) {
        /* respuesta no JSON */
      }
      throw Exception(mensaje);
    }

    final data = jsonDecode(resp.body) as Map<String, dynamic>;
    await _guardar(data);
  }

  Future<void> _guardar(Map<String, dynamic> data) async {
    _accessToken = data['access_token'] as String?;
    _refreshToken = data['refresh_token'] as String?;
    final segundos = (data['expires_in'] as num?)?.toInt() ?? 1800;
    _expira = DateTime.now().add(Duration(seconds: segundos));
    _leerClaims(_accessToken);

    await _storage.write(key: _kAccess, value: _accessToken);
    await _storage.write(key: _kRefresh, value: _refreshToken);
    await _storage.write(key: _kExpira, value: _expira?.toIso8601String());
    await _storage.write(key: _kUsuario, value: usuario);
    await _storage.write(key: _kRoles, value: roles.join(','));
    await _storage.write(key: _kKeycloak, value: keycloakUrl);
    await _storage.write(key: _kRealm, value: realm);
    await _storage.write(key: _kClient, value: clientId);
  }

  void _leerClaims(String? token) {
    if (token == null) return;
    final partes = token.split('.');
    if (partes.length < 2) return;
    try {
      var payload = partes[1].replaceAll('-', '+').replaceAll('_', '/');
      payload = payload.padRight((payload.length + 3) ~/ 4 * 4, '=');
      final json =
          jsonDecode(utf8.decode(base64.decode(payload))) as Map<String, dynamic>;
      usuario = json['preferred_username'] as String?;
      final realmAccess = json['realm_access'] as Map<String, dynamic>?;
      final lista = realmAccess?['roles'] as List?;
      roles = lista?.map((e) => e.toString()).toList() ?? const [];
    } catch (_) {
      /* token opaco */
    }
  }

  /// Renueva el access_token con el refresh_token.
  Future<bool> refrescar() async {
    final refresh = _refreshToken;
    if (refresh == null || refresh.isEmpty) return false;

    try {
      final uri = Uri.parse(
        '$keycloakUrl/realms/$realm/protocol/openid-connect/token',
      );
      final resp = await http
          .post(
            uri,
            headers: {'Content-Type': 'application/x-www-form-urlencoded'},
            body: {
              'grant_type': 'refresh_token',
              'client_id': clientId,
              'refresh_token': refresh,
            },
          )
          .timeout(const Duration(seconds: 20));

      if (resp.statusCode != 200) return false;
      final data = jsonDecode(resp.body) as Map<String, dynamic>;
      await _guardar(data);
      return true;
    } catch (_) {
      return false;
    }
  }

  /// Devuelve un token válido, renovándolo si está por expirar.
  Future<String?> tokenValido() async {
    if (autenticado) return _accessToken;
    if (await refrescar()) return _accessToken;
    return null;
  }

  Future<void> logout() async {
    _accessToken = null;
    _refreshToken = null;
    _expira = null;
    usuario = null;
    roles = const [];
    await _storage.delete(key: _kAccess);
    await _storage.delete(key: _kRefresh);
    await _storage.delete(key: _kExpira);
    await _storage.delete(key: _kUsuario);
    await _storage.delete(key: _kRoles);
  }
}
