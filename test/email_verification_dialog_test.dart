import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:taxi_passenger/features/auth/email_verification_dialog.dart';

void main() {
  Future<void> openDialog(
    WidgetTester tester, {
    required Future<void> Function() resend,
    required Future<bool> Function() check,
    String? initialMessage,
  }) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: EmailVerificationDialog(
            onResend: resend,
            onCheck: check,
            initialMessage: initialMessage,
          ),
        ),
      ),
    );
  }

  testWidgets('Opnieuw versturen stuurt één aanvraag', (tester) async {
    var sends = 0;
    await openDialog(
      tester,
      resend: () async {
        sends++;
      },
      check: () async => false,
    );
    await tester.tap(find.text('Opnieuw versturen'));
    await tester.pumpAndSettle();
    expect(sends, 1);
    expect(
      find.textContaining('Nieuwe verificatiemail aangevraagd'),
      findsOneWidget,
    );
  });

  testWidgets('Bevestiging wordt gecontroleerd, niet aangenomen', (tester) async {
    var confirmed = false;
    await openDialog(
      tester,
      resend: () async {},
      check: () async => confirmed,
    );
    await tester.tap(find.text('Ik heb bevestigd'));
    await tester.pumpAndSettle();
    expect(find.textContaining('nog niet bevestigd'), findsOneWidget);
    confirmed = true;
    await tester.tap(find.text('Ik heb bevestigd'));
    await tester.pumpAndSettle();
    expect(find.text('E-mailadres bevestigd'), findsOneWidget);
    expect(find.text('Opnieuw versturen'), findsNothing);
  });

  testWidgets('Geen extra mail wanneer adres al bevestigd is', (tester) async {
    var sends = 0;
    await openDialog(
      tester,
      resend: () async {
        sends++;
      },
      check: () async => true,
    );
    await tester.tap(find.text('Opnieuw versturen'));
    await tester.pumpAndSettle();
    expect(sends, 0);
    expect(find.text('E-mailadres bevestigd'), findsOneWidget);
  });

  testWidgets('Fout bij mail geeft hersteloptie', (tester) async {
    await openDialog(
      tester,
      resend: () async {
        throw StateError('test');
      },
      check: () async => false,
      initialMessage: 'Account aangemaakt.',
    );
    await tester.tap(find.text('Opnieuw versturen'));
    await tester.pumpAndSettle();
    expect(find.textContaining('kon niet worden aangevraagd'), findsOneWidget);
    expect(find.text('Opnieuw versturen'), findsOneWidget);
    expect(find.text('Later'), findsOneWidget);
  });
}
