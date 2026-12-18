import 'dart:convert';
import 'package:latlong2/latlong.dart';

import 'package:http/http.dart' as http;

class ZizzrMapService {
  static const String _baseUrl = String.fromEnvironment('ZIZZR_API_URL');

  static Future<Map<String, dynamic>> _post(
    String path,
    Map<String, dynamic> data,
  ) async {
    if (_baseUrl.isEmpty) {
      throw StateError('ZIZZR_API_URL ontbreekt.');
    }

    final response = await http
        .post(
          Uri.parse('$_baseUrl/api/maps/$path'),
          headers: {'Content-Type': 'application/json'},
          body: jsonEncode(data),
        )
        .timeout(const Duration(seconds: 120));

    final decoded = jsonDecode(response.body);

    if (decoded is! Map<String, dynamic>) {
      throw const FormatException('Ongeldig antwoord van de kaartdienst.');
    }

    if (response.statusCode != 200) {
      throw Exception(
        decoded['error'] ?? 'Kaartdienst tijdelijk niet beschikbaar.',
      );
    }

    return decoded;
  }

  static Future<List<dynamic>> searchAddress(String query) async {
    final data = await _post('search', {'query': query});

    return data['results'] as List<dynamic>;
  }

  static Future<Map<String, dynamic>> reverseAddress({
    required double latitude,
    required double longitude,
  }) async {
    final data = await _post('reverse', {
      'latitude': latitude,
      'longitude': longitude,
    });

    return Map<String, dynamic>.from(data['result'] as Map);
  }

  static List<LatLng> routePoints(Map<String, dynamic> data) {
    final coordinates = data['coordinates'] as List<dynamic>;

    return coordinates.map<LatLng>((coordinate) {
      return LatLng(
        (coordinate[1] as num).toDouble(),
        (coordinate[0] as num).toDouble(),
      );
    }).toList();
  }

  static Future<Map<String, dynamic>> getRoute({
    required double pickupLatitude,
    required double pickupLongitude,
    required double destinationLatitude,
    required double destinationLongitude,
  }) async {
    return _post('route', {
      'pickup': {'latitude': pickupLatitude, 'longitude': pickupLongitude},
      'destination': {
        'latitude': destinationLatitude,
        'longitude': destinationLongitude,
      },
    });
  }
}
