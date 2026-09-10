import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme/app_theme.dart';

/// Kit de componentes visuales del SMRE: gradientes, profundidad 3D,
/// animaciones de presión y elementos pulsantes.

/// Paleta de colores para diferenciar cada bus y su recorrido en el mapa.
class ColoresFlota {
  static const List<Color> colores = [
    Color(0xFF2E75B6), // azul
    Color(0xFF27AE60), // verde
    Color(0xFF8E44AD), // morado
    Color(0xFFE67E22), // naranja
    Color(0xFF16A085), // turquesa
    Color(0xFFD35400), // teja
    Color(0xFFC2185B), // rosa fuerte
    Color(0xFF5D6D7E), // gris azulado
    Color(0xFFB7791F), // ocre
    Color(0xFF00838F), // cian oscuro
  ];

  static Color para(int indice) => colores[indice.abs() % colores.length];
}

/// AppBar con gradiente institucional y esquinas inferiores redondeadas.
class GradienteHeader extends StatelessWidget implements PreferredSizeWidget {
  final String titulo;
  final List<Widget>? actions;
  final Widget? leading;

  const GradienteHeader({super.key, required this.titulo, this.actions, this.leading});

  @override
  Size get preferredSize => const Size.fromHeight(kToolbarHeight);

  @override
  Widget build(BuildContext context) {
    return AppBar(
      title: Text(titulo),
      leading: leading,
      actions: actions,
      flexibleSpace: Container(
        decoration: const BoxDecoration(gradient: AppColors.gradientePrimario),
      ),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(bottom: Radius.circular(18)),
      ),
      shadowColor: AppColors.primario.withValues(alpha: 0.5),
      elevation: 8,
    );
  }
}

/// Botón principal con gradiente, sombra 3D y efecto de presión.
class BotonGradiente extends StatelessWidget {
  final String texto;
  final IconData? icono;
  final VoidCallback? onPressed;
  final bool cargando;

  const BotonGradiente({
    super.key,
    required this.texto,
    this.icono,
    this.onPressed,
    this.cargando = false,
  });

  @override
  Widget build(BuildContext context) {
    final habilitado = onPressed != null && !cargando;
    return AnimatedScale(
      scale: habilitado ? 1.0 : 0.98,
      duration: const Duration(milliseconds: 150),
      child: DecoratedBox(
        decoration: BoxDecoration(
          gradient: habilitado
              ? AppColors.gradientePrimario
              : LinearGradient(colors: [Colors.grey.shade400, Colors.grey.shade300]),
          borderRadius: BorderRadius.circular(14),
          boxShadow: habilitado ? AppColors.sombra3D(blur: 16) : [],
        ),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            borderRadius: BorderRadius.circular(14),
            onTap: habilitado ? onPressed : null,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (cargando)
                    const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                    )
                  else if (icono != null)
                    Icon(icono, color: Colors.white, size: 20),
                  if ((cargando || icono != null) && texto.isNotEmpty)
                    const SizedBox(width: 10),
                  if (texto.isNotEmpty)
                    Text(
                      texto,
                      style: const TextStyle(
                        color: Colors.white,
                        fontWeight: FontWeight.w800,
                        fontSize: 15,
                        letterSpacing: 0.2,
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

/// Tarjeta con profundidad 3D y efecto de presión al tocar.
class Tarjeta3D extends StatefulWidget {
  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsetsGeometry padding;
  final EdgeInsetsGeometry? margin;
  final Gradient? gradiente;

  const Tarjeta3D({
    super.key,
    required this.child,
    this.onTap,
    this.padding = const EdgeInsets.all(16),
    this.margin,
    this.gradiente,
  });

  @override
  State<Tarjeta3D> createState() => _Tarjeta3DState();
}

class _Tarjeta3DState extends State<Tarjeta3D> {
  bool _presionada = false;

  @override
  Widget build(BuildContext context) {
    return MouseRegion(
      cursor: widget.onTap != null ? SystemMouseCursors.click : MouseCursor.defer,
      child: GestureDetector(
        onTapDown: widget.onTap != null ? (_) => setState(() => _presionada = true) : null,
        onTapUp: widget.onTap != null ? (_) => setState(() => _presionada = false) : null,
        onTapCancel: widget.onTap != null ? () => setState(() => _presionada = false) : null,
        onTap: widget.onTap,
        child: AnimatedScale(
          scale: _presionada ? 0.97 : 1.0,
          duration: const Duration(milliseconds: 120),
          curve: Curves.easeOut,
          child: AnimatedContainer(
            duration: const Duration(milliseconds: 160),
            margin: widget.margin,
            padding: widget.padding,
            decoration: BoxDecoration(
              gradient: widget.gradiente,
              color: widget.gradiente == null ? Colors.white : null,
              borderRadius: BorderRadius.circular(16),
              boxShadow: _presionada
                  ? AppColors.sombra3D(blur: 6, offset: const Offset(0, 2))
                  : AppColors.sombra3D(blur: 14),
            ),
            child: widget.child,
          ),
        ),
      ),
    );
  }
}

/// Elemento que pulsa suavemente (para estados de espera y puntos en vivo).
class Pulsador extends StatefulWidget {
  final Widget child;
  final Duration duracion;

  const Pulsador({super.key, required this.child, this.duracion = const Duration(milliseconds: 1500)});

  @override
  State<Pulsador> createState() => _PulsadorState();
}

class _PulsadorState extends State<Pulsador> with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: widget.duracion)..repeat(reverse: true);
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (context, child) {
        final t = Curves.easeInOut.transform(_ctrl.value);
        return Transform.translate(
          offset: Offset(0, -6 * t),
          child: Transform.scale(scale: 1 + 0.06 * t, child: child),
        );
      },
      child: widget.child,
    );
  }
}

/// Punto "en vivo" que late (indicador de conexión/actividad).
class PuntoEnVivo extends StatelessWidget {
  final Color color;
  final double tamano;

  const PuntoEnVivo({super.key, required this.color, this.tamano = 8});

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: const Duration(milliseconds: 900),
      curve: Curves.easeOut,
      builder: (context, t, child) => Stack(
        alignment: Alignment.center,
        children: [
          Transform.scale(
            scale: 1 + t * 0.9,
            child: Container(
              width: tamano,
              height: tamano,
              decoration: BoxDecoration(
                color: color.withValues(alpha: (1 - t) * 0.35),
                shape: BoxShape.circle,
              ),
            ),
          ),
          Container(
            width: tamano,
            height: tamano,
            decoration: BoxDecoration(color: color, shape: BoxShape.circle),
          ),
        ],
      ),
    );
  }
}

/// Entrada animada (deslizamiento + desvanecimiento) para listas/contenidos.
class EntradaAnimada extends StatelessWidget {
  final Widget child;
  final int orden;
  final Duration duracion;

  const EntradaAnimada({
    super.key,
    required this.child,
    this.orden = 0,
    this.duracion = const Duration(milliseconds: 420),
  });

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: duracion + Duration(milliseconds: 70 * orden.clamp(0, 10)),
      curve: Curves.easeOutCubic,
      builder: (context, t, child) {
        return Opacity(
          opacity: t.clamp(0, 1),
          child: Transform.translate(
            offset: Offset(0, 24 * (1 - t)),
            child: child,
          ),
        );
      },
      child: child,
    );
  }
}

/// Encabezado con gradiente para diálogos (ícono + título).
class EncabezadoDialogo extends StatelessWidget {
  final IconData icono;
  final String titulo;
  final Color color;

  const EncabezadoDialogo({
    super.key,
    required this.icono,
    required this.titulo,
    this.color = AppColors.primario,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            gradient: AppColors.gradientePrimario,
            shape: BoxShape.circle,
            boxShadow: AppColors.sombra3D(blur: 12, color: color),
          ),
          child: Icon(icono, color: Colors.white, size: 30),
        ),
        const SizedBox(height: 12),
        Text(titulo, style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
      ],
    );
  }
}

/// Fondo decorativo de pantalla (círculos difuminados sobre gradiente).
class FondoDecorativo extends StatelessWidget {
  final Widget child;
  const FondoDecorativo({super.key, required this.child});

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: const BoxDecoration(gradient: AppColors.gradienteLogin),
      child: Stack(
        children: [
          Positioned(
            top: -80,
            right: -60,
            child: _circulo(220, Colors.white.withValues(alpha: 0.06)),
          ),
          Positioned(
            top: 120,
            left: -70,
            child: _circulo(180, Colors.white.withValues(alpha: 0.05)),
          ),
          Positioned(
            bottom: -60,
            right: 40,
            child: _circulo(150, AppColors.acento.withValues(alpha: 0.18)),
          ),
          child,
        ],
      ),
    );
  }

  Widget _circulo(double tamano, Color color) {
    return Container(
      width: tamano,
      height: tamano,
      decoration: BoxDecoration(
        shape: BoxShape.circle,
        color: color,
        boxShadow: [
          BoxShadow(
            color: color.withValues(alpha: 0.5),
            blurRadius: 60,
            spreadRadius: 20,
          ),
        ],
      ),
    );
  }
}

/// Badge numérico redondeado (para numerar recintos/paradas).
class BadgeNumero extends StatelessWidget {
  final int numero;
  final Color color;
  final Color textoColor;
  final double tamano;

  const BadgeNumero({
    super.key,
    required this.numero,
    this.color = AppColors.acento,
    this.textoColor = Colors.white,
    this.tamano = 26,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: tamano,
      height: tamano,
      alignment: Alignment.center,
      decoration: BoxDecoration(
        gradient: LinearGradient(colors: [color, Color.lerp(color, Colors.black, 0.15)!]),
        borderRadius: BorderRadius.circular(tamano / 2),
        boxShadow: AppColors.sombra3D(blur: 6, offset: const Offset(0, 2), color: color),
      ),
      child: Text(
        '$numero',
        style: TextStyle(
          color: textoColor,
          fontSize: tamano * 0.45,
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }
}

/// Anillo giratorio tipo "escaneando".
class AnilloEscaneo extends StatefulWidget {
  final double tamano;
  final Color color;
  const AnilloEscaneo({super.key, this.tamano = 64, this.color = AppColors.acento});

  @override
  State<AnilloEscaneo> createState() => _AnilloEscaneoState();
}

class _AnilloEscaneoState extends State<AnilloEscaneo> with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(vsync: this, duration: const Duration(seconds: 2))..repeat();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _ctrl,
      builder: (context, child) {
        return Transform.rotate(
          angle: 2 * math.pi * _ctrl.value,
          child: child,
        );
      },
      child: SizedBox(
        width: widget.tamano,
        height: widget.tamano,
        child: Stack(
          children: [
            SizedBox(
              width: widget.tamano,
              height: widget.tamano,
              child: CircularProgressIndicator(
                strokeWidth: 3,
                value: 0.75,
                color: widget.color,
                backgroundColor: widget.color.withValues(alpha: 0.15),
              ),
            ),
            Center(
              child: Icon(Icons.qr_code_scanner, color: widget.color, size: widget.tamano * 0.42),
            ),
          ],
        ),
      ),
    );
  }
}
