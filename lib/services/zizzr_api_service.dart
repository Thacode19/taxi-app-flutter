import 'dart:convert';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:http/http.dart' as http;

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

    final token = await user.getIdToken(true);

    final response = await http
        .post(
          Uri.parse('$_baseUrl$path'),
          headers: {
            'Authorization': 'Bearer $token',
            'Content-Type': 'application/json',
          },
          body: jsonEncode(data),
        )
        .timeout(const Duration(seconds: 20));

    Map<String, dynamic> result;

    try {
      final decoded = jsonDecode(response.body);
      result = decoded is Map<String, dynamic> ? decoded : <String, dynamic>{};
    } on FormatException {
      throw ZizzrApiException(
        response.statusCode,
        'Ongeldig antwoord van de server.',
      );
    }

    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw ZizzrApiException(
        response.statusCode,
        result['error']?.toString() ?? 'Er is iets misgegaan.',
      );
    }

    return result;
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
        .timeout(const Duration(seconds: 20));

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
    return post('/api/rides/accept', {'rideId': rideId});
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
