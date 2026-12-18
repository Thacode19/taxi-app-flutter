import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:url_launcher/url_launcher.dart';

class ZizzrTileConfig {
  static const String apiKey = String.fromEnvironment('GEOAPIFY_TILE_KEY');

  static const String urlTemplate =
      'https://maps.geoapify.com/v1/tile/'
      'osm-carto/{z}/{x}/{y}.png?apiKey=$apiKey';
}

class ZizzrMapAttribution extends StatelessWidget {
  const ZizzrMapAttribution({super.key});

  @override
  Widget build(BuildContext context) {
    return RichAttributionWidget(
      permanentHeight: 24,
      attributions: [
        TextSourceAttribution(
          '© OpenStreetMap contributors',
          onTap: () => launchUrl(
            Uri.parse('https://www.openstreetmap.org/copyright'),
            mode: LaunchMode.externalApplication,
          ),
        ),
        TextSourceAttribution(
          'Powered by Geoapify',
          onTap: () => launchUrl(
            Uri.parse('https://www.geoapify.com/'),
            mode: LaunchMode.externalApplication,
          ),
        ),
      ],
    );
  }
}
