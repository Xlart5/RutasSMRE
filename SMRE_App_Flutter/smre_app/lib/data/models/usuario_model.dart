enum RolUsuario { chofer, monitorizador, administrador }

RolUsuario rolFromString(String value) {
  switch (value) {
    case 'chofer':
      return RolUsuario.chofer;
    case 'monitorizador':
      return RolUsuario.monitorizador;
    case 'administrador':
      return RolUsuario.administrador;
    default:
      throw ArgumentError('Rol desconocido: $value');
  }
}

String rolToString(RolUsuario rol) => rol.name;

class UsuarioModel {
  final String uid;
  final String nombre;
  final String email;
  final RolUsuario rol;
  final String? municipioAsignado;
  final String? vehiculoPlaca;
  final String? carnetIdentidad;
  final String? celular;
  final bool activo;

  const UsuarioModel({
    required this.uid,
    required this.nombre,
    required this.email,
    required this.rol,
    this.municipioAsignado,
    this.vehiculoPlaca,
    this.carnetIdentidad,
    this.celular,
    this.activo = true,
  });

  /// Perfil completo: nombre completo + carnet + celular registrados.
  /// Los choferes no pueden continuar sin tener estos datos (RF14).
  bool get perfilCompleto =>
      (nombre?.trim().isNotEmpty ?? false) &&
      (carnetIdentidad?.trim().isNotEmpty ?? false) &&
      (celular?.trim().isNotEmpty ?? false);

  factory UsuarioModel.fromMap(String uid, Map<String, dynamic> map) {
    return UsuarioModel(
      uid: uid,
      nombre: map['nombre'] as String? ?? '',
      email: map['email'] as String? ?? '',
      rol: rolFromString(map['rol'] as String? ?? 'chofer'),
      municipioAsignado: map['municipioAsignado'] as String?,
      vehiculoPlaca: map['vehiculoPlaca'] as String?,
      carnetIdentidad: map['carnetIdentidad'] as String?,
      celular: map['celular'] as String?,
      activo: map['activo'] as bool? ?? true,
    );
  }

  Map<String, dynamic> toMap() {
    return {
      'nombre': nombre,
      'email': email,
      'rol': rolToString(rol),
      'municipioAsignado': municipioAsignado,
      'vehiculoPlaca': vehiculoPlaca,
      'carnetIdentidad': carnetIdentidad,
      'celular': celular,
      'activo': activo,
    };
  }

  UsuarioModel copyWith({
    String? nombre,
    String? municipioAsignado,
    String? vehiculoPlaca,
    String? carnetIdentidad,
    String? celular,
    bool? activo,
  }) {
    return UsuarioModel(
      uid: uid,
      nombre: nombre ?? this.nombre,
      email: email,
      rol: rol,
      municipioAsignado: municipioAsignado ?? this.municipioAsignado,
      vehiculoPlaca: vehiculoPlaca ?? this.vehiculoPlaca,
      carnetIdentidad: carnetIdentidad ?? this.carnetIdentidad,
      celular: celular ?? this.celular,
      activo: activo ?? this.activo,
    );
  }
}
