import 'package:firebase_core/firebase_core.dart';

/// Firebase-configuratie voor lokale emulator-tests.
///
/// Dit project-ID is uitsluitend bedoeld voor lokale ontwikkeling.
/// Gebruik deze configuratie nooit voor productie.
class FirebaseEmulatorOptions {
  static const String projectId = 'demo-taxi-security';

  static const FirebaseOptions options = FirebaseOptions(
    apiKey: 'AIzaSyAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    appId: '1:1234567890:android:demo',
    messagingSenderId: '1234567890',
    projectId: projectId,
    storageBucket: 'demo-taxi-security.appspot.com',
  );
}
