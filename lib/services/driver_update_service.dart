import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// Reads the installed Android versionCode, not a manually maintained string.
class DriverUpdateService {
  static const _channel = MethodChannel('zizzr/app_version');

  static Future<int?> installedBuild() async {
    if (kIsWeb || defaultTargetPlatform != TargetPlatform.android) return null;
    final build = await _channel.invokeMethod<int>('buildNumber');
    if (build == null || build <= 0) {
      throw StateError('Android-buildnummer niet beschikbaar.');
    }
    return build;
  }
}

class DriverUpdatePolicy {
  final int minimumBuild;
  final int latestBuild;
  final Uri? downloadUrl;

  const DriverUpdatePolicy(this.minimumBuild, this.latestBuild, this.downloadUrl);

  factory DriverUpdatePolicy.fromData(Map<String, dynamic>? data) {
    if (data == null) return const DriverUpdatePolicy(0, 0, null);
    final minimum = data['minimumBuild'];
    final latest = data['latestBuild'];
    final url = data['downloadUrl'];
    if (minimum is! int ||
        latest is! int ||
        minimum < 0 ||
        latest < minimum ||
        latest > 2100000000) {
      throw const FormatException('Ongeldige updateconfiguratie.');
    }
    if (latest == 0) return const DriverUpdatePolicy(0, 0, null);
    if (url is! String ||
        !RegExp(
          r'^https://github\.com/Thacode19/taxi-app-flutter/releases/download/[A-Za-z0-9._-]+/[A-Za-z0-9._-]+\.apk$',
        ).hasMatch(url)) {
      throw const FormatException('Ongeldige APK-downloadlink.');
    }
    return DriverUpdatePolicy(minimum, latest, Uri.parse(url));
  }

  bool requiredFor(int? build) =>
      minimumBuild > 0 && (build == null || build < minimumBuild);

  bool availableFor(int? build) =>
      latestBuild > 0 && (build == null || build < latestBuild);
}
