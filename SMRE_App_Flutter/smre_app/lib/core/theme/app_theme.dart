import 'package:flutter/material.dart';

/// Sistema de diseño del SMRE — paleta institucional (sección 4.11.6.1)
/// enriquecida con gradientes, profundidad 3D y superficies modernas.
class AppColors {
  static const primario = Color(0xFF1F3864); // azul marino institucional
  static const primarioOscuro = Color(0xFF142343);
  static const acento = Color(0xFF2E75B6); // azul medio, acciones
  static const acentoClaro = Color(0xFF5FA1E0);
  static const enRuta = Color(0xFF27AE60); // verde, estado normal
  static const alerta = Color(0xFFC0392B); // rojo, anomalías
  static const advertencia = Color(0xFFE1A100); // ámbar, sin señal temporal
  static const grisRuta = Color(0xFF9AA0A6); // gris, rutas alternativas
  static const fondo = Color(0xFFF4F6FB); // fondo general claro
  static const superficie = Colors.white;
  static const oro = Color(0xFFD4A017); // acento institucional dorado

  /// Gradiente principal (azul marino → azul medio) para headers y botones.
  static const gradientePrimario = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    colors: [primarioOscuro, primario, Color(0xFF2E5FA3)],
  );

  /// Gradiente del fondo de la app (muy sutil).
  static const gradienteFondo = LinearGradient(
    begin: Alignment.topCenter,
    end: Alignment.bottomCenter,
    colors: [Color(0xFFEAF0FA), fondo],
  );

  /// Gradiente dramático para la pantalla de login.
  static const gradienteLogin = LinearGradient(
    begin: Alignment.topLeft,
    end: Alignment.bottomRight,
    stops: [0.0, 0.55, 1.0],
    colors: [Color(0xFF101C36), primario, Color(0xFF2E5FA3)],
  );

  /// Sombra "3D" estándar para tarjetas y botones.
  static List<BoxShadow> sombra3D({double blur = 14, Offset offset = const Offset(0, 6), Color? color}) => [
        BoxShadow(
          color: (color ?? const Color(0xFF1F3864)).withValues(alpha: 0.22),
          blurRadius: blur,
          offset: offset,
        ),
        BoxShadow(
          color: Colors.white.withValues(alpha: 0.6),
          blurRadius: 2,
          offset: const Offset(0, -1),
        ),
      ];
}

class AppTheme {
  static ThemeData light() {
    final colorScheme = ColorScheme.fromSeed(
      seedColor: AppColors.primario,
      primary: AppColors.primario,
      secondary: AppColors.acento,
      tertiary: AppColors.oro,
      error: AppColors.alerta,
      surface: AppColors.superficie,
    );

    final base = ThemeData(
      useMaterial3: true,
      colorScheme: colorScheme,
      scaffoldBackgroundColor: AppColors.fondo,
      splashFactory: InkRipple.splashFactory,
    );

    return base.copyWith(
      // Tipografía con jerarquía más marcada.
      textTheme: base.textTheme.apply(
        bodyColor: const Color(0xFF1A2440),
        displayColor: const Color(0xFF1A2440),
      ),

      // Transiciones de página suaves y modernas.
      pageTransitionsTheme: const PageTransitionsTheme(
        builders: {
          TargetPlatform.android: ZoomPageTransitionsBuilder(),
          TargetPlatform.windows: ZoomPageTransitionsBuilder(),
        },
      ),

      appBarTheme: const AppBarTheme(
        backgroundColor: AppColors.primario,
        foregroundColor: Colors.white,
        elevation: 0,
        centerTitle: false,
        titleTextStyle: TextStyle(
          color: Colors.white,
          fontSize: 18,
          fontWeight: FontWeight.w700,
          letterSpacing: 0.2,
        ),
        iconTheme: IconThemeData(color: Colors.white),
      ),

      cardTheme: CardThemeData(
        color: AppColors.superficie,
        elevation: 0,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        margin: EdgeInsets.zero,
      ),

      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: Colors.white,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide(color: Colors.grey.shade300),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide(color: Colors.grey.shade300),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: AppColors.acento, width: 1.8),
        ),
        labelStyle: TextStyle(color: Colors.grey.shade700),
      ),

      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: AppColors.acento,
          foregroundColor: Colors.white,
          minimumSize: const Size(64, 48),
          padding: const EdgeInsets.symmetric(horizontal: 20),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
          elevation: 3,
          shadowColor: AppColors.primario.withValues(alpha: 0.4),
        ),
      ),

      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size(64, 46),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          side: BorderSide(color: Colors.grey.shade300),
          textStyle: const TextStyle(fontWeight: FontWeight.w600),
        ),
      ),

      floatingActionButtonTheme: FloatingActionButtonThemeData(
        backgroundColor: AppColors.acento,
        foregroundColor: Colors.white,
        elevation: 6,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      ),

      chipTheme: base.chipTheme.copyWith(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        labelStyle: const TextStyle(fontWeight: FontWeight.w600),
      ),

      dialogTheme: DialogThemeData(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        backgroundColor: Colors.white,
        titleTextStyle: const TextStyle(
          fontSize: 18,
          fontWeight: FontWeight.w800,
          color: Color(0xFF1A2440),
        ),
      ),

      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        backgroundColor: AppColors.primarioOscuro,
      ),

      tabBarTheme: const TabBarThemeData(
        indicatorSize: TabBarIndicatorSize.tab,
        dividerColor: Colors.transparent,
      ),

      dividerTheme: DividerThemeData(color: Colors.grey.shade200, thickness: 1),

      listTileTheme: const ListTileThemeData(
        iconColor: AppColors.acento,
        shape: RoundedRectangleBorder(),
      ),

      segmentedButtonTheme: SegmentedButtonThemeData(
        style: ButtonStyle(
          shape: WidgetStatePropertyAll(
            RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
          ),
          side: WidgetStatePropertyAll(BorderSide(color: Colors.grey.shade300)),
          textStyle: const WidgetStatePropertyAll(
            TextStyle(fontWeight: FontWeight.w700, fontSize: 12),
          ),
        ),
      ),

      progressIndicatorTheme: const ProgressIndicatorThemeData(color: AppColors.acento),
    );
  }
}
