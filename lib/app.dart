import 'package:flutter/material.dart';

import 'core/theme/zizzr_theme.dart';
import 'features/auth/auth_gate.dart';

class MyApp extends StatelessWidget {
  const MyApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Zizzr',
      debugShowCheckedModeBanner: false,
      theme: ZizzrTheme.light,
      themeMode: ThemeMode.light,
      home: const AuthGate(),
    );
  }
}
