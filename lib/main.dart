import 'package:firebase_analytics/firebase_analytics.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart' as flutter_services;
import 'package:flutter/material.dart';
import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:cloud_functions/cloud_functions.dart';
import 'package:firebase_crashlytics/firebase_crashlytics.dart';
//import 'services/zizzr_api_service.dart';

import 'firebase_options.dart';
import 'firebase_emulator_options.dart';
import 'services/notification_service.dart';
import 'app.dart';

// Bepaalt of we de lokale Firebase-emulators gebruiken.
const bool useFirebaseEmulators = bool.fromEnvironment(
  'USE_FIREBASE_EMULATORS',
  defaultValue: false,
);

// De Flutter-buildflavor: emulator of production.
const String? appFlavor = kIsWeb
    ? (useFirebaseEmulators ? 'emulator' : 'production')
    : flutter_services.appFlavor;

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Stop wanneer geen bekende Flutter-flavor is geselecteerd.
  if (appFlavor != 'emulator' && appFlavor != 'production') {
    throw StateError(
      'VEILIGHEIDSSTOP: onbekende of ontbrekende Flutter-flavor: $appFlavor',
    );
  }
  // Beveiliging: een emulator-build mag geen productie-Firebase gebruiken.
  if (appFlavor == 'emulator' && !useFirebaseEmulators) {
    throw StateError(
      'VEILIGHEIDSSTOP: emulator-flavor vereist '
      'USE_FIREBASE_EMULATORS=true',
    );
  }

  // Beveiliging: productie-flavor mag niet als emulatortest draaien.
  if (appFlavor == 'production' && useFirebaseEmulators) {
    throw StateError(
      'VEILIGHEIDSSTOP: gebruik de emulator-flavor '
      'voor Firebase-emulatortests.',
    );
  }

  // Firebase initialiseren met de juiste configuratie.
  await Firebase.initializeApp(
    options: useFirebaseEmulators
        ? (kIsWeb
              ? FirebaseEmulatorOptions.web
              : FirebaseEmulatorOptions.options)
        : DefaultFirebaseOptions.currentPlatform,
  );

  if (useFirebaseEmulators) {
    // Geen Analytics- of Crashlytics-gegevens verzamelen tijdens tests.
    if (!kIsWeb) {
      await FirebaseAnalytics.instance.setAnalyticsCollectionEnabled(false);
    }

    if (!kIsWeb) {
      await FirebaseCrashlytics.instance.setCrashlyticsCollectionEnabled(false);
    }

    // Fysieke Samsung via USB + ADB Reverse:
    // 127.0.0.1 verwijst naar de ontwikkelcomputer.
    const host = '127.0.0.1';

    // Firebase Authentication Emulator.
    await FirebaseAuth.instance.useAuthEmulator(
      host,
      9099,
      automaticHostMapping: false,
    );

    // Cloud Firestore Emulator.
    FirebaseFirestore.instance.useFirestoreEmulator(
      host,
      8085,
      automaticHostMapping: false,
    );
    FirebaseFirestore.instance.settings = const Settings(
      persistenceEnabled: false,
    );

    // Cloud Functions Emulator.
    FirebaseFunctions.instanceFor(
      region: 'us-central1',
    ).useFunctionsEmulator(host, 5001, automaticHostMapping: false);

    debugPrint('Firebase EMULATOR MODE: demo-taxi-security');
  } else if (!kIsWeb) {
    // Productie: Flutter-fouten doorsturen naar Crashlytics.
    FlutterError.onError = (FlutterErrorDetails details) {
      FlutterError.presentError(details);

      FirebaseCrashlytics.instance.recordFlutterFatalError(details);
    };

    // Productie: overige fouten doorsturen naar Crashlytics.
    PlatformDispatcher.instance.onError = (Object error, StackTrace stack) {
      FirebaseCrashlytics.instance.recordError(error, stack, fatal: true);

      return true;
    };

    // Pushnotificaties alleen in productiemodus initialiseren.
    //await NotificationService().init();
  }
  // Houd de Crashlytics-gebruikersidentificatie centraal bij.
  // Tijdens emulatortests wordt deze listener niet gestart.
  if (!kIsWeb && !useFirebaseEmulators) {
    FirebaseAuth.instance.authStateChanges().listen((user) {
      FirebaseCrashlytics.instance.setUserIdentifier(user?.uid ?? '');
    });
  }

  // Lokale notificaties in beide modi initialiseren.
  if (!kIsWeb) await NotificationService().init();

  runApp(const MyApp());

  //   runApp(const MyApp());

  // if (useFirebaseEmulators) {
  //   FirebaseAuth.instance.authStateChanges().listen((user) async {
  //     if (user == null) return;

  //     try {
  //       final uid = await ZizzrApiService.getAuthenticatedUserId();
  //       debugPrint('ZIZZR API AUTH SUCCESS: $uid');
  //     } catch (e) {
  //       debugPrint('ZIZZR API AUTH FAILED: $e');
  //     }
  //   });
  // }
}
