import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_theme.dart';
import '../../../core/widgets/ui_kit.dart';
import '../../providers/auth_provider.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _emailCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  bool _ocultarPass = true;

  @override
  void dispose() {
    _emailCtrl.dispose();
    _passCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final loginState = ref.watch(loginControllerProvider);
    final cargando = loginState.isLoading;
    final ancho = MediaQuery.of(context).size.width;

    ref.listen(loginControllerProvider, (previous, next) {
      next.whenOrNull(
        error: (err, __) => ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(err.toString()),
            backgroundColor: AppColors.alerta,
            behavior: SnackBarBehavior.floating,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          ),
        ),
      );
    });

    return Scaffold(
      body: FondoDecorativo(
        child: Center(
          child: SingleChildScrollView(
            padding: EdgeInsets.symmetric(
              horizontal: ancho < 520 ? 22 : 32,
              vertical: 32,
            ),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 430),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  // --- Marca con animación de entrada ---
                  EntradaAnimada(
                    orden: 0,
                    child: Column(
                      children: [
                        Pulsador(
                          child: Container(
                            padding: const EdgeInsets.all(18),
                            decoration: BoxDecoration(
                              color: Colors.white,
                              shape: BoxShape.circle,
                              boxShadow: [
                                BoxShadow(
                                  color: Colors.black.withValues(alpha: 0.35),
                                  blurRadius: 30,
                                  offset: const Offset(0, 12),
                                ),
                              ],
                            ),
                            child: const Icon(
                              Icons.how_to_vote_rounded,
                              size: 46,
                              color: AppColors.primario,
                            ),
                          ),
                        ),
                        const SizedBox(height: 18),
                        const Text(
                          'SMRE',
                          style: TextStyle(
                            color: Colors.white,
                            fontSize: 34,
                            fontWeight: FontWeight.w900,
                            letterSpacing: 4,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Sistema de Monitoreo y Rutas Electorales',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: Colors.white.withValues(alpha: 0.75),
                            fontSize: 13,
                            fontWeight: FontWeight.w500,
                            letterSpacing: 0.4,
                          ),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 34),

                  // --- Tarjeta 3D del formulario ---
                  EntradaAnimada(
                    orden: 1,
                    child: Container(
                      padding: const EdgeInsets.all(26),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(24),
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.4),
                            blurRadius: 40,
                            offset: const Offset(0, 18),
                          ),
                        ],
                      ),
                      child: Form(
                        key: _formKey,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Text(
                              'Iniciar sesión',
                              style: Theme.of(context).textTheme.titleLarge?.copyWith(
                                    fontWeight: FontWeight.w900,
                                  ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Ingrese con su cuenta institucional',
                              style: TextStyle(color: Colors.grey.shade600, fontSize: 13),
                            ),
                            const SizedBox(height: 22),
                            TextFormField(
                              controller: _emailCtrl,
                              keyboardType: TextInputType.emailAddress,
                              decoration: const InputDecoration(
                                labelText: 'Correo',
                                prefixIcon: Icon(Icons.person_outline),
                              ),
                              validator: (v) =>
                                  (v == null || !v.contains('@')) ? 'Ingrese un correo válido' : null,
                            ),
                            const SizedBox(height: 14),
                            TextFormField(
                              controller: _passCtrl,
                              obscureText: _ocultarPass,
                              decoration: InputDecoration(
                                labelText: 'Contraseña',
                                prefixIcon: const Icon(Icons.lock_outline),
                                suffixIcon: IconButton(
                                  icon: Icon(_ocultarPass ? Icons.visibility_off : Icons.visibility),
                                  onPressed: () => setState(() => _ocultarPass = !_ocultarPass),
                                ),
                              ),
                              validator: (v) =>
                                  (v == null || v.length < 6) ? 'Mínimo 6 caracteres' : null,
                            ),
                            const SizedBox(height: 22),
                            Center(
                              child: FractionallySizedBox(
                                widthFactor: 1,
                                child: BotonGradiente(
                                  texto: 'Ingresar',
                                  icono: Icons.arrow_forward_rounded,
                                  cargando: cargando,
                                  onPressed: _submit,
                                ),
                              ),
                            ),
                            const SizedBox(height: 16),
                            Row(
                              children: [
                                const Expanded(child: Divider()),
                                Padding(
                                  padding: const EdgeInsets.symmetric(horizontal: 12),
                                  child: Text('o',
                                      style: TextStyle(fontSize: 12, color: Colors.grey.shade500)),
                                ),
                                const Expanded(child: Divider()),
                              ],
                            ),
                            const SizedBox(height: 16),
                            _BotonGoogle(
                              habilitado: !cargando,
                              onPressed: _submitGoogle,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 24),
                  EntradaAnimada(
                    orden: 2,
                    child: Text(
                      'Tribunal Electoral Departamental de Cochabamba',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 12,
                        color: Colors.white.withValues(alpha: 0.55),
                        fontWeight: FontWeight.w500,
                        letterSpacing: 0.3,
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

  void _submit() {
    if (!_formKey.currentState!.validate()) return;
    ref.read(loginControllerProvider.notifier).login(_emailCtrl.text, _passCtrl.text);
  }

  void _submitGoogle() {
    ref.read(loginControllerProvider.notifier).loginConGoogle();
  }
}

/// Botón oficial de Google con tarjeta blanca, borde sutil y sombra.
class _BotonGoogle extends StatelessWidget {
  final VoidCallback? onPressed;
  final bool habilitado;
  const _BotonGoogle({required this.habilitado, required this.onPressed});

  @override
  Widget build(BuildContext context) {
    return AnimatedScale(
      scale: habilitado ? 1.0 : 0.98,
      duration: const Duration(milliseconds: 150),
      child: Material(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: habilitado ? onPressed : null,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: Colors.grey.shade300),
              boxShadow: [
                BoxShadow(
                  color: Colors.grey.shade300,
                  blurRadius: 8,
                  offset: const Offset(0, 3),
                ),
              ],
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                // "G" oficial con los 4 colores de Google.
                SizedBox(
                  width: 22,
                  height: 22,
                  child: CustomPaint(painter: _GLogoPainter()),
                ),
                const SizedBox(width: 12),
                const Text(
                  'Continuar con Google',
                  style: TextStyle(
                    color: Color(0xFF3C4043),
                    fontWeight: FontWeight.w700,
                    fontSize: 15,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Dibuja el logotipo "G" de Google con CustomPaint (sin assets).
class _GLogoPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final centro = Offset(size.width / 2, size.height / 2);
    final radio = size.width / 2 - 1.8;
    const trazo = 3.4;
    final rect = Rect.fromCircle(center: centro, radius: radio);

    Paint pincel(Color color) => Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = trazo
      ..strokeCap = StrokeCap.round
      ..color = color;

    const pi = 3.14159265;
    // Anillo multicolor con pequeños huecos (sentido horario desde la derecha).
    canvas.drawArc(rect, -pi * 0.14, pi * 0.62, false, pincel(const Color(0xFF4285F4))); // azul
    canvas.drawArc(rect, pi * 0.52, pi * 0.30, false, pincel(const Color(0xFF34A853))); // verde
    canvas.drawArc(rect, pi * 0.86, pi * 0.28, false, pincel(const Color(0xFFFBBC05))); // amarillo
    canvas.drawArc(rect, pi * 1.18, pi * 0.66, false, pincel(const Color(0xFFEA4335))); // rojo
    // Barra horizontal del trazo central de la "G".
    canvas.drawLine(
      Offset(centro.dx + 1, centro.dy),
      Offset(rect.right, centro.dy),
      pincel(const Color(0xFF4285F4)),
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
