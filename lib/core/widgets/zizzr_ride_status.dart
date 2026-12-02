import 'package:flutter/material.dart';

import '../theme/zizzr_theme.dart';

class ZizzrRideStatus extends StatelessWidget {
  final String status;
  final bool isWaiting;

  const ZizzrRideStatus({
    super.key,
    required this.status,
    this.isWaiting = false,
  });

  String get title {
    switch (status) {
      case 'accepted':
        return 'Je chauffeur is onderweg';
      case 'arrived':
        return 'Je chauffeur is gearriveerd';
      case 'started':
        return isWaiting
            ? 'Je rit is tijdelijk gepauzeerd'
            : 'Onderweg naar je bestemming';
      default:
        return 'Jouw rit';
    }
  }

  String get subtitle {
    switch (status) {
      case 'accepted':
        return 'Maak je klaar voor vertrek.';
      case 'arrived':
        return 'Je chauffeur wacht op je.';
      case 'started':
        return isWaiting
            ? 'De wachttijd wordt bijgehouden.'
            : 'Een fijne rit met Zizzr.';
      default:
        return 'Je ritstatus wordt bijgewerkt.';
    }
  }

  IconData get icon {
    switch (status) {
      case 'arrived':
        return Icons.location_on_rounded;
      case 'started':
        return isWaiting ? Icons.timer_outlined : Icons.navigation_rounded;
      default:
        return Icons.local_taxi_rounded;
    }
  }

  @override
  Widget build(BuildContext context) {
    final color = isWaiting ? ZizzrColors.warning : ZizzrColors.success;

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: ZizzrColors.border),
      ),
      child: Row(
        children: [
          Container(
            width: 46,
            height: 46,
            decoration: BoxDecoration(
              color: color.withValues(alpha: 0.10),
              borderRadius: BorderRadius.circular(14),
            ),
            child: Icon(icon, color: color),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: Theme.of(context).textTheme.titleMedium),
                const SizedBox(height: 4),
                Text(subtitle, style: Theme.of(context).textTheme.bodySmall),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
