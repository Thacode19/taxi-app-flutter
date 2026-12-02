import 'package:flutter/material.dart';

class ZizzrColors {
  ZizzrColors._();

  static const primary = Color(0xFF101820);
  static const accent = Color(0xFF34D399);
  static const background = Color(0xFFF5F7FA);
  static const surface = Color(0xFFFFFFFF);

  static const textPrimary = Color(0xFF101820);
  static const textSecondary = Color(0xFF64748B);
  static const border = Color(0xFFE2E8F0);

  static const success = Color(0xFF15803D);
  static const warning = Color(0xFFD97706);
  static const danger = Color(0xFFDC2626);
}

class ZizzrTheme {
  ZizzrTheme._();

  static ThemeData get light {
    final colorScheme =
        ColorScheme.fromSeed(
          seedColor: ZizzrColors.primary,
          brightness: Brightness.light,
        ).copyWith(
          primary: ZizzrColors.primary,
          onPrimary: Colors.white,
          secondary: ZizzrColors.accent,
          onSecondary: ZizzrColors.primary,
          surface: ZizzrColors.surface,
          onSurface: ZizzrColors.textPrimary,
          error: ZizzrColors.danger,
          onError: Colors.white,
          outline: ZizzrColors.border,
        );

    final base = ThemeData(useMaterial3: true, colorScheme: colorScheme);

    return base.copyWith(
      scaffoldBackgroundColor: ZizzrColors.background,

      textTheme: base.textTheme.copyWith(
        headlineMedium: const TextStyle(
          fontSize: 28,
          fontWeight: FontWeight.w700,
          color: ZizzrColors.textPrimary,
          letterSpacing: -0.8,
        ),
        titleLarge: const TextStyle(
          fontSize: 22,
          fontWeight: FontWeight.w700,
          color: ZizzrColors.textPrimary,
        ),
        titleMedium: const TextStyle(
          fontSize: 16,
          fontWeight: FontWeight.w600,
          color: ZizzrColors.textPrimary,
        ),
        bodyMedium: const TextStyle(
          fontSize: 14,
          color: ZizzrColors.textPrimary,
        ),
        bodySmall: const TextStyle(
          fontSize: 12,
          color: ZizzrColors.textSecondary,
        ),
      ),

      appBarTheme: const AppBarTheme(
        backgroundColor: ZizzrColors.surface,
        foregroundColor: ZizzrColors.primary,
        elevation: 0,
        scrolledUnderElevation: 0,
        surfaceTintColor: Colors.transparent,
        centerTitle: false,
        titleTextStyle: TextStyle(
          fontSize: 22,
          fontWeight: FontWeight.w700,
          color: ZizzrColors.primary,
        ),
      ),

      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: ZizzrColors.primary,
          foregroundColor: Colors.white,
          disabledBackgroundColor: ZizzrColors.border,
          disabledForegroundColor: ZizzrColors.textSecondary,
          elevation: 0,
          minimumSize: const Size(0, 56),
          padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
      ),

      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size(0, 56),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
        ),
      ),

      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: ZizzrColors.primary,
          minimumSize: const Size(0, 52),
          side: const BorderSide(color: ZizzrColors.border),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
          ),
          textStyle: const TextStyle(fontSize: 15, fontWeight: FontWeight.w600),
        ),
      ),

      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: ZizzrColors.background,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 18,
        ),
        hintStyle: const TextStyle(color: ZizzrColors.textSecondary),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: BorderSide.none,
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: ZizzrColors.border),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(14),
          borderSide: const BorderSide(color: ZizzrColors.primary, width: 1.5),
        ),
      ),

      cardTheme: CardThemeData(
        color: ZizzrColors.surface,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(20),
          side: const BorderSide(color: ZizzrColors.border),
        ),
      ),

      floatingActionButtonTheme: FloatingActionButtonThemeData(
        backgroundColor: ZizzrColors.surface,
        foregroundColor: ZizzrColors.primary,
        elevation: 2,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
      ),

      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: ZizzrColors.surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
        ),
      ),

      snackBarTheme: SnackBarThemeData(
        backgroundColor: ZizzrColors.primary,
        contentTextStyle: const TextStyle(color: Colors.white),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),

      dividerTheme: const DividerThemeData(
        color: ZizzrColors.border,
        thickness: 1,
      ),
    );
  }
}
