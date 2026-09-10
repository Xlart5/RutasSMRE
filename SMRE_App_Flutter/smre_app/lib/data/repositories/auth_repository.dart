import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:google_sign_in/google_sign_in.dart';

import '../models/usuario_model.dart';

/// Excepción de dominio para errores de autenticación legibles por el usuario.
class AuthException implements Exception {
  final String mensaje;
  AuthException(this.mensaje);
  @override
  String toString() => mensaje;
}

/// Client ID OAuth web del proyecto Firebase. Se usa como serverClientId
/// para que Google devuelva el idToken en Android de forma confiable.
const String kGoogleServerClientId =
    '203714325474-vieklai2sbe1pt2ikmcmrouo3h52pbfg.apps.googleusercontent.com';

class AuthRepository {
  final FirebaseAuth _auth;
  final FirebaseFirestore _firestore;

  AuthRepository({FirebaseAuth? auth, FirebaseFirestore? firestore})
      : _auth = auth ?? FirebaseAuth.instance,
        _firestore = firestore ?? FirebaseFirestore.instance;

  Stream<User?> get authStateChanges => _auth.authStateChanges();

  User? get currentUser => _auth.currentUser;

  Future<UsuarioModel> login(String email, String password) async {
    try {
      final credential = await _auth.signInWithEmailAndPassword(
        email: email.trim(),
        password: password,
      );
      final uid = credential.user!.uid;
      return await obtenerPerfil(uid);
    } on FirebaseAuthException catch (e) {
      throw AuthException(_mensajeError(e.code));
    }
  }

  /// Inicio de sesión con cuenta Google (encargados de bus).
  /// - Web: popup de Firebase Auth.
  /// - Android/iOS: flujo nativo con google_sign_in.
  /// Si es el primer ingreso del usuario, se crea automáticamente su perfil
  /// con rol 'chofer' (el administrador puede cambiarlo después).
  Future<UsuarioModel> signInWithGoogle() async {
    try {
      UserCredential credential;
      if (kIsWeb) {
        credential = await _auth.signInWithPopup(GoogleAuthProvider());
      } else {
        final googleUser = await GoogleSignIn(serverClientId: kGoogleServerClientId).signIn();
        if (googleUser == null) {
          throw AuthException('Inicio de sesión cancelado.');
        }
        final googleAuth = await googleUser.authentication;
        final cred = GoogleAuthProvider.credential(
          accessToken: googleAuth.accessToken,
          idToken: googleAuth.idToken,
        );
        credential = await _auth.signInWithCredential(cred);
      }
      final user = credential.user!;
      return await _perfilOAutocreado(user);
    } on AuthException {
      rethrow;
    } on FirebaseAuthException catch (e) {
      if (e.code == 'popup-closed-by-user' || e.code == 'cancelled-popup-request') {
        throw AuthException('Inicio de sesión cancelado.');
      }
      if (e.code == 'operation-not-allowed') {
        throw AuthException(
          'El acceso con Google no está habilitado en el proyecto de Firebase. '
          'Contacte al administrador.',
        );
      }
      throw AuthException(_mensajeError(e.code));
    } catch (e) {
      final detalle = e.toString();
      if (detalle.contains('ApiException: 10') || detalle.contains('DEVELOPER_ERROR')) {
        throw AuthException(
          'Error de configuración de Google Sign-In: verifique que la huella '
          'SHA-1 de la app esté registrada en Firebase y que el proveedor '
          'Google esté habilitado en Authentication.',
        );
      }
      if (detalle.contains('ApiException: 12501') || detalle.contains('Canceled')) {
        throw AuthException('Inicio de sesión cancelado.');
      }
      throw AuthException(
        'No se pudo iniciar sesión con Google. Verifique su conexión e intente nuevamente.',
      );
    }
  }

  /// Devuelve el perfil del usuario; si no existe (primer ingreso con Google),
  /// lo crea automáticamente con rol 'chofer'.
  Future<UsuarioModel> _perfilOAutocreado(User user) async {
    final ref = _firestore.collection('usuarios').doc(user.uid);
    final snap = await ref.get();
    if (snap.exists && snap.data() != null) {
      return obtenerPerfil(user.uid);
    }
    final data = <String, dynamic>{
      'uid': user.uid,
      'nombre': user.displayName ?? user.email?.split('@').first ?? 'Usuario',
      'email': user.email ?? '',
      'rol': 'chofer',
      'municipioAsignado': '',
      'carnetIdentidad': '',
      'celular': '',
      'activo': true,
      'creadoEn': DateTime.now().toIso8601String(),
      'registroViaGoogle': true,
    };
    await ref.set(data);
    return UsuarioModel.fromMap(user.uid, data);
  }

  Future<void> logout() => _auth.signOut();

  Future<UsuarioModel> obtenerPerfil(String uid) async {
    final doc = await _firestore.collection('usuarios').doc(uid).get();
    if (!doc.exists) {
      throw AuthException('No se encontró el perfil del usuario. Contacte al administrador.');
    }
    final data = doc.data();
    if (data == null || (data['activo'] as bool? ?? true) == false) {
      throw AuthException('Su cuenta se encuentra desactivada. Contacte al administrador.');
    }
    return UsuarioModel.fromMap(uid, data);
  }

  Stream<UsuarioModel?> perfilStream(String uid) {
    return _firestore.collection('usuarios').doc(uid).snapshots().map((doc) {
      if (!doc.exists || doc.data() == null) return null;
      return UsuarioModel.fromMap(uid, doc.data()!);
    });
  }

  String _mensajeError(String code) {
    switch (code) {
      case 'user-not-found':
      case 'wrong-password':
      case 'invalid-credential':
        return 'Usuario o contraseña incorrectos.';
      case 'user-disabled':
        return 'Esta cuenta ha sido deshabilitada.';
      case 'too-many-requests':
        return 'Demasiados intentos. Intente nuevamente en unos minutos.';
      case 'network-request-failed':
        return 'Sin conexión a internet. Verifique su conectividad.';
      default:
        return 'No se pudo iniciar sesión. Intente nuevamente.';
    }
  }
}
