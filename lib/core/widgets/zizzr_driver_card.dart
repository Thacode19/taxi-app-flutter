import 'package:flutter/material.dart';

import '../theme/zizzr_theme.dart';

class ZizzrDriverCard extends StatelessWidget {
  final Map<String, dynamic> driver;
  final double? averageRating;
  final int ratingCount;

  const ZizzrDriverCard({
    super.key,
    required this.driver,
    required this.averageRating,
    required this.ratingCount,
  });

  String _value(String key, String fallback) {
    final value = driver[key];

    return value is String && value.trim().isNotEmpty ? value.trim() : fallback;
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    final name = _value('name', 'Jouw chauffeur');
    final vehicle = _value('vehicle', 'Voertuig onbekend');
    final plate = _value('plateNumber', 'Niet beschikbaar');
    final phone = _value('phone', '');

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(color: ZizzrColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const CircleAvatar(
                radius: 28,
                backgroundColor: Color(0xFFE6F5ED),
                child: Icon(
                  Icons.person_rounded,
                  size: 30,
                  color: ZizzrColors.primary,
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(name, style: theme.textTheme.titleMedium),
                    const SizedBox(height: 5),
                    Row(
                      children: [
                        const Icon(
                          Icons.star_rounded,
                          color: ZizzrColors.warning,
                          size: 18,
                        ),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Text(
                            averageRating != null && ratingCount > 0
                                ? '${averageRating!.toStringAsFixed(1)}'
                                      ' ($ratingCount beoordelingen)'
                                : 'Nog geen beoordelingen',
                            style: theme.textTheme.bodySmall,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(vehicle, style: theme.textTheme.bodyMedium),
                  ],
                ),
              ),
            ],
          ),

          const SizedBox(height: 16),

          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: ZizzrColors.background,
              borderRadius: BorderRadius.circular(14),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text('Kenteken', style: theme.textTheme.bodySmall),
                      const SizedBox(height: 4),
                      Text(
                        plate,
                        style: const TextStyle(
                          fontSize: 20,
                          fontWeight: FontWeight.w800,
                          letterSpacing: 1,
                        ),
                      ),
                    ],
                  ),
                ),
                const Icon(
                  Icons.directions_car_rounded,
                  color: ZizzrColors.primary,
                  size: 30,
                ),
              ],
            ),
          ),

          if (phone.isNotEmpty) ...[
            const SizedBox(height: 14),
            Row(
              children: [
                const Icon(
                  Icons.phone_outlined,
                  size: 20,
                  color: ZizzrColors.success,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: SelectableText(
                    phone,
                    style: theme.textTheme.titleMedium,
                  ),
                ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}
