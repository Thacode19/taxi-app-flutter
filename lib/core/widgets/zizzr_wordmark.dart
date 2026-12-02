import 'package:flutter/material.dart';

import '../theme/zizzr_theme.dart';

class ZizzrWordmark extends StatelessWidget {
  final double fontSize;
  final bool light;

  const ZizzrWordmark({super.key, this.fontSize = 30, this.light = false});

  @override
  Widget build(BuildContext context) {
    return Text.rich(
      TextSpan(
        text: 'zizz',
        children: [
          TextSpan(
            text: 'r',
            style: TextStyle(
              color: light ? ZizzrColors.accent : ZizzrColors.success,
            ),
          ),
        ],
      ),
      semanticsLabel: 'Zizzr',
      style: TextStyle(
        fontSize: fontSize,
        fontWeight: FontWeight.w900,
        letterSpacing: -1.8,
        color: light ? Colors.white : ZizzrColors.primary,
      ),
    );
  }
}
