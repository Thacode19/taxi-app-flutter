import 'dart:convert';
import 'driver_update_service.dart';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:http/http.dart' as http;
import 'dart:async';

class ZizzrApiException implements Exception {
  final int statusCode;
  final String message;

  ZizzrApiException(this.statusCode, this.message);

  @override
  String toString() => message;
}

class ZizzrApiService {
  static const String _baseUrl = String.fromEnvironment('ZIZZR_API_URL');

  static Future<Map<String, dynamic>> post(
    String path,
    Map<String, dynamic> data,
  ) async {
    if (_baseUrl.isEmpty) {
      throw StateError('ZIZZR_API_URL ontbreekt. Configureer de API-URL.');
    }

    final user = FirebaseAuth.instance.currentUser;

    if (user == null) {
      throw ZizzrApiException(401, 'Je moet ingelogd zijn.');
    }

    final isCreate = path == '/api/rides/create';
    final isQuote = isCreate && data['quoteOnly'] == true;
    final isLocation = path == '/api/rides/location';

    final timeout = isCreate
        ? const Duration(seconds: 120)
        : isLocation
        ? const Duration(seconds: 10)
        : const Duration(seconds: 30);

    final maxAttempts = isQuote ? 2 : 1;

    for (var attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        final token = await user.getIdToken();

        if (token == null || token.isEmpty) {
          throw ZizzrApiException(
            401,
            'Je sessie is verlopen. Log opnieuw in.',
          );
        }

        final response = await http
            .post(
              Uri.parse('$_baseUrl$path'),
              headers: {
                'Authorization': 'Bearer $token',
                'Content-Type': 'application/json',
              },
              body: jsonEncode(data),
            )
            .timeout(timeout);

        if (isQuote &&
            attempt < maxAttempts &&
            [502, 503, 504].contains(response.statusCode)) {
          await Future<void>.delayed(const Duration(seconds: 2));
          continue;
        }

        Map<String, dynamic> result;

        try {
          final decoded = jsonDecode(response.body);

          if (decoded is! Map<String, dynamic>) {
            throw const FormatException('Ongeldig JSON-object');
          }

          result = decoded;
        } on FormatException {
          throw ZizzrApiException(
            response.statusCode,
            'De server is tijdelijk niet beschikbaar.',
          );
        }

        if (response.statusCode < 200 || response.statusCode >= 300) {
          throw ZizzrApiException(
            response.statusCode,
            result['error']?.toString() ?? 'Er is iets misgegaan.',
          );
        }

        return result;
      } on TimeoutException {
        if (attempt < maxAttempts) {
          await Future<void>.delayed(const Duration(seconds: 2));
          continue;
        }

        throw ZizzrApiException(
          408,
          isCreate && !isQuote
              ? 'Geen bevestiging ontvangen. Controleer eerst '
                    'of je rit al is aangemaakt.'
              : 'De server reageert langzaam. '
                    'Probeer het opnieuw.',
        );
      } on http.ClientException {
        if (attempt < maxAttempts) {
          await Future<void>.delayed(const Duration(seconds: 2));
          continue;
        }

        throw ZizzrApiException(
          503,
          isCreate && !isQuote
              ? 'Verbinding verbroken. Controleer eerst '
                    'of je rit al is aangemaakt.'
              : 'Verbinding met Zizzr mislukt. '
                    'Controleer je internetverbinding.',
        );
      }
    }

    throw ZizzrApiException(503, 'Zizzr is tijdelijk niet beschikbaar.');
  }

  static Future<Map<String, dynamic>> get(String path) async {
    if (_baseUrl.isEmpty) {
      throw StateError('ZIZZR_API_URL ontbreekt.');
    }

    final user = FirebaseAuth.instance.currentUser;

    if (user == null) {
      throw ZizzrApiException(401, 'Je moet ingelogd zijn.');
    }

    final token = await user.getIdToken();

    if (token == null || token.isEmpty) {
      throw ZizzrApiException(401, 'Je sessie is verlopen.');
    }

    try {
      final response = await http
          .get(
            Uri.parse('$_baseUrl$path'),
            headers: {
              'Authorization': 'Bearer $token',
              'Accept': 'application/json',
            },
          )
          .timeout(const Duration(seconds: 120));

      final decoded = jsonDecode(response.body);

      if (decoded is! Map<String, dynamic>) {
        throw const FormatException('Ongeldig serverantwoord.');
      }

      if (response.statusCode < 200 || response.statusCode >= 300) {
        throw ZizzrApiException(
          response.statusCode,
          decoded['error']?.toString() ?? 'Er is iets misgegaan.',
        );
      }

      return decoded;
    } on TimeoutException {
      throw ZizzrApiException(408, 'De server reageert langzaam.');
    } on http.ClientException {
      throw ZizzrApiException(503, 'Verbinding met Zizzr mislukt.');
    } on FormatException {
      throw ZizzrApiException(503, 'Ongeldig serverantwoord.');
    }
  }

  static Future<Map<String, dynamic>> getActiveAdminRides() {
    return get('/api/admin/rides/active');
  }

  static Future<Map<String, dynamic>> getAdminAuditLogs() {
    return get('/api/admin/audit');
  }

  static Future<Map<String, dynamic>> adminCancelRide({
    required String rideId,
    required String reason,
    required String expectedStatus,
  }) {
    return post('/api/admin/rides/cancel', {
      'rideId': rideId,
      'reason': reason,
      'expectedStatus': expectedStatus,
    });
  }

  static Future<String> getAuthenticatedUserId() async {
    final user = FirebaseAuth.instance.currentUser;

    if (user == null) {
      throw ZizzrApiException(401, 'Je bent niet ingelogd.');
    }

    final token = await user.getIdToken();

    final response = await http
        .get(
          Uri.parse('$_baseUrl/api/me'),
          headers: {'Authorization': 'Bearer $token'},
        )
        .timeout(const Duration(seconds: 120));

    if (response.statusCode != 200) {
      throw ZizzrApiException(
        response.statusCode,
        'API-authenticatie mislukt: ${response.body}',
      );
    }

    final data = jsonDecode(response.body) as Map<String, dynamic>;
    return data['uid'] as String;
  }

  static Future<Map<String, dynamic>> updateRideLocation({
    required String rideId,
    required double latitude,
    required double longitude,
    required double accuracy,
  }) async {
    return post('/api/rides/location', {
      'rideId': rideId,
      'latitude': latitude,
      'longitude': longitude,
      'accuracy': accuracy,
    });
  }

  static Future<Map<String, dynamic>> completeRide({
    required String rideId,
  }) async {
    return post('/api/rides/complete', {'rideId': rideId});
  }

  static Future<Map<String, dynamic>> toggleRideWait({
    required String rideId,
    required String action,
  }) async {
    return post('/api/rides/wait', {'rideId': rideId, 'action': action});
  }

  static Future<Map<String, dynamic>> updateRideStatus({
    required String rideId,
    required String action,
  }) async {
    return post('/api/rides/status', {'rideId': rideId, 'action': action});
  }

  static Future<Map<String, dynamic>> cancelRide({
    required String rideId,
    String reason = 'driver_cancelled',
  }) async {
    return post('/api/rides/cancel', {'rideId': rideId, 'reason': reason});
  }

  static Future<Map<String, dynamic>> createRide({
    required double pickupLatitude,
    required double pickupLongitude,
    required double destinationLatitude,
    required double destinationLongitude,
    bool quoteOnly = false,
    String? expectedPricing,
    double? expectedPrice,
  }) async {
    return post('/api/rides/create', {
      'pickup': {'latitude': pickupLatitude, 'longitude': pickupLongitude},
      'destination': {
        'latitude': destinationLatitude,
        'longitude': destinationLongitude,
      },
      if (quoteOnly) 'quoteOnly': true,
      'expectedPricing': ?expectedPricing,
      'expectedPrice': ?expectedPrice,
    });
  }

  static Future<Map<String, dynamic>> acceptRide({
    required String rideId,
  }) async {
    return post('/api/rides/accept', {
      'rideId': rideId,
      'appBuild': await DriverUpdateService.installedBuild(),
    });
  }

  static Future<Map<String, dynamic>> cancelPassengerRide({
    required String rideId,
  }) async {
    return post('/api/rides/passenger-cancel', {'rideId': rideId});
  }

  static Future<void> submitRideRating({
    required String rideId,
    required int stars,
    String comment = '',
  }) async {
    await post('/api/rides/rating', {
      'rideId': rideId,
      'stars': stars,
      'comment': comment,
    });
  }
}
