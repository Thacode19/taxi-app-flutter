import 'package:flutter_test/flutter_test.dart';
import 'package:taxi_passenger/services/driver_update_service.dart';

void main() {
  const url =
      'https://github.com/Thacode19/taxi-app-flutter/releases/download/v1.0.1/zizzr-driver.apk';

  test('missing policy leaves existing versions usable', () {
    final policy = DriverUpdatePolicy.fromData(null);
    expect(policy.requiredFor(null), isFalse);
    expect(policy.availableFor(2), isFalse);
  });

  test('optional and required updates are distinct', () {
    final policy = DriverUpdatePolicy.fromData({
      'minimumBuild': 3,
      'latestBuild': 4,
      'downloadUrl': url,
    });
    expect(policy.requiredFor(2), isTrue);
    expect(policy.requiredFor(null), isTrue);
    expect(policy.requiredFor(3), isFalse);
    expect(policy.availableFor(3), isTrue);
    expect(policy.availableFor(4), isFalse);
    expect(policy.downloadUrl.toString(), url);
  });

  test('invalid configuration cannot redirect to an unrelated APK', () {
    expect(
      () => DriverUpdatePolicy.fromData({
        'minimumBuild': 3,
        'latestBuild': 3,
        'downloadUrl': 'https://example.com/zizzr.apk',
      }),
      throwsFormatException,
    );
  });
}
