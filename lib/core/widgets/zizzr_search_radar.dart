import 'package:flutter/material.dart';

import '../theme/zizzr_theme.dart';

class ZizzrSearchRadar extends StatefulWidget {
  const ZizzrSearchRadar({super.key});

  @override
  State<ZizzrSearchRadar> createState() => _ZizzrSearchRadarState();
}

class _ZizzrSearchRadarState extends State<ZizzrSearchRadar>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();

    _controller = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 3),
    )..repeat();
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 230,
      height: 230,
      child: Stack(
        alignment: Alignment.center,
        children: [
          for (final size in [230.0, 180.0, 130.0])
            Container(
              width: size,
              height: size,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: ZizzrColors.accent.withValues(alpha: 0.05),
                border: Border.all(
                  color: ZizzrColors.accent.withValues(alpha: 0.30),
                ),
              ),
            ),

          RotationTransition(
            turns: _controller,
            child: Container(
              width: 230,
              height: 230,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                gradient: SweepGradient(
                  colors: [
                    Colors.transparent,
                    Colors.transparent,
                    ZizzrColors.accent.withValues(alpha: 0.35),
                  ],
                  stops: const [0.0, 0.70, 1.0],
                ),
              ),
            ),
          ),

          Container(
            width: 76,
            height: 76,
            decoration: const BoxDecoration(
              color: ZizzrColors.primary,
              shape: BoxShape.circle,
            ),
            child: const Icon(
              Icons.local_taxi_rounded,
              color: Colors.white,
              size: 36,
            ),
          ),
        ],
      ),
    );
  }
}
