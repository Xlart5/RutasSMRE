import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/ui_kit.dart';
import '../../../data/models/usuario_model.dart';
import '../../providers/auth_provider.dart';
import '../../providers/core_providers.dart';

/// Pantalla obligatoria del primer ingreso (RF14): el chofer/encargado debe
/// completar sus datos personales para poder entrar al sistema.
/// La placa del bus es opcional y puede agregarla después.
class CompletarPerfilScreen extends ConsumerStatefulWidget {
  const CompletarPerfilScreen({super.key});

  @override
  ConsumerState<CompletarPerfilScreen> createState() => _CompletarPerfilScreenState();
}

class _CompletarPerfilScreenState extends ConsumerState<CompletarPerfilScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _nombreCtrl;
  final _ciCtrl = TextEditingController();
  final _celularCtrl = TextEditingController();
  final _placaCtrl = TextEditingController();
  bool _guardando = false;

  @override
  void initState() {
    super.initState();
    final perfil = ref.read(perfilUsuarioProvider).value;
    _nombreCtrl = TextEditingController(text: perfil?.nombre ?? '');
  }

  @override
  void dispose() {
    _nombreCtrl.dispose();
    _ciCtrl.dispose();
    _celularCtrl.dispose();
    _placaCtrl.dispose();
    super.dispose();
  }

  Future<void> _guardar() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() => _guardando = true);

    final perfil = ref.read(perfilUsuarioProvider).value;
    if (perfil == null) {
      setState(() => _guardando = false);
      return;
    }

    final data = <String, dynamic>{
      'nombre': _nombreCtrl.text.trim(),
      'carnetIdentidad': _ciCtrl.text.trim(),
      'celular': _celularCtrl.text.trim(),
      if (_placaCtrl.text.trim().isNotEmpty) 'vehiculoPlaca': _placaCtrl.text.trim(),
    };

    try {
      await FirebaseFirestore.instance.collection('usuarios').doc(perfil.uid).update(data);
      if (!mounted) return;
      // El stream del perfil se actualiza y el router lo redirige solo;
      // por seguridad, navegamos también al inicio del rol.
      context.go(perfil.rol == RolUsuario.chofer ? '/chofer/ruta' : '/admin');
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('No se pudo guardar: $e. Verifique su conexión.'),
            backgroundColor: AppColors.alerta,
          ),
        );
        setState(() => _guardando = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final perfil = ref.watch(perfilUsuarioProvider).value;

    return Scaffold(
      appBar: GradienteHeader(
        titulo: 'Completa tu información',
        actions: [
          IconButton(
            icon: const Icon(Icons.logout),
            tooltip: 'Cerrar sesión y cambiar de cuenta',
            onPressed: () => ref.read(authRepositoryProvider).logout(),
          ),
        ],
      ),
      body: Container(
        decoration: const BoxDecoration(gradient: AppColors.gradienteFondo),
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 440),
              child: Column(
                children: [
                  EntradaAnimada(
                    orden: 0,
                    child: Container(
                      padding: const EdgeInsets.all(20),
                      decoration: BoxDecoration(
                        gradient: AppColors.gradientePrimario,
                        shape: BoxShape.circle,
                        boxShadow: AppColors.sombra3D(blur: 18, offset: const Offset(0, 8)),
                      ),
                      child: const Icon(Icons.badge_outlined, color: Colors.white, size: 34),
                    ),
                  ),
                  const SizedBox(height: 16),
                  Text(
                    '¡Bienvenido, ${perfil?.nombre?.split(' ').first ?? 'chofer'}!',
                    style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w900),
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Registre sus datos para la jornada electoral.\n'
                    'Son obligatorios para poder continuar.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: Colors.grey.shade600, fontSize: 13, height: 1.4),
                  ),
                  const SizedBox(height: 22),
                  EntradaAnimada(
                    orden: 1,
                    child: Tarjeta3D(
                      padding: const EdgeInsets.all(22),
                      child: Form(
                        key: _formKey,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            TextFormField(
                              controller: _nombreCtrl,
                              textCapitalization: TextCapitalization.words,
                              decoration: const InputDecoration(
                                labelText: 'Nombre completo *',
                                prefixIcon: Icon(Icons.person_outline),
                              ),
                              validator: (v) => (v == null || v.trim().isEmpty)
                                  ? 'Ingrese su nombre completo'
                                  : null,
                            ),
                            const SizedBox(height: 12),
                            TextFormField(
                              controller: _ciCtrl,
                              textCapitalization: TextCapitalization.characters,
                              decoration: const InputDecoration(
                                labelText: 'Carnet de identidad (CI) *',
                                hintText: 'Ej: 7452211',
                                prefixIcon: Icon(Icons.badge_outlined),
                              ),
                              validator: (v) => (v == null || v.trim().isEmpty)
                                  ? 'Ingrese su carnet de identidad'
                                  : null,
                            ),
                            const SizedBox(height: 12),
                            TextFormField(
                              controller: _celularCtrl,
                              keyboardType: TextInputType.phone,
                              decoration: const InputDecoration(
                                labelText: 'Número de celular *',
                                hintText: 'Ej: 70123456',
                                prefixIcon: Icon(Icons.phone_outlined),
                              ),
                              validator: (v) => (v == null || v.trim().length < 7)
                                  ? 'Ingrese un número de celular válido'
                                  : null,
                            ),
                            const SizedBox(height: 12),
                            TextFormField(
                              controller: _placaCtrl,
                              textCapitalization: TextCapitalization.characters,
                              decoration: const InputDecoration(
                                labelText: 'Placa del bus (opcional)',
                                hintText: 'Puede agregarla después',
                                prefixIcon: Icon(Icons.directions_bus_outlined),
                              ),
                            ),
                            const SizedBox(height: 20),
                            BotonGradiente(
                              texto: 'Guardar y continuar',
                              icono: Icons.check_rounded,
                              cargando: _guardando,
                              onPressed: _guardar,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
