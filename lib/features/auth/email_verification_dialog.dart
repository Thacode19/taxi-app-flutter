import 'package:flutter/material.dart';

import '../../services/auth_service.dart';

Future<String> sendInitialVerification(AuthService auth) async {
  try {
    await auth.sendVerificationEmail();
    return 'Verificatiemail aangevraagd. Controleer ook je spam.';
  } catch (_) {
    return 'Je account is aangemaakt, maar de verificatiemail kon niet '
        'worden aangevraagd. Probeer opnieuw.';
  }
}

Future<void> showEmailVerificationDialog(
  BuildContext context,
  AuthService auth, {
  String? initialMessage,
}) async {
  final user = auth.currentUser;
  if (user == null) return;
  await showDialog<void>(
    context: context,
    builder: (_) => EmailVerificationDialog(
      initiallyVerified: user.emailVerified,
      initialMessage: initialMessage,
      onResend: auth.sendVerificationEmail,
      onCheck: auth.refreshEmailVerification,
    ),
  );
}

class EmailVerificationDialog extends StatefulWidget {
  const EmailVerificationDialog({
    super.key,
    required this.onResend,
    required this.onCheck,
    this.initiallyVerified = false,
    this.initialMessage,
  });

  final Future<void> Function() onResend;
  final Future<bool> Function() onCheck;
  final bool initiallyVerified;
  final String? initialMessage;

  @override
  State<EmailVerificationDialog> createState() =>
      _EmailVerificationDialogState();
}

class _EmailVerificationDialogState extends State<EmailVerificationDialog> {
  late bool verified = widget.initiallyVerified;
  late String message = widget.initialMessage ??
      'Bevestig je e-mailadres via de link in je inbox of spam.';
  bool busy = false;

  Future<void> resend() async {
    if (busy || verified) return;
    setState(() => busy = true);
    String result;
    bool confirmed = false;
    try {
      // Avoid sending again if the user already confirmed externally.
      confirmed = await widget.onCheck();
      if (!confirmed) await widget.onResend();
      result = confirmed
          ? 'Je e-mailadres is bevestigd.'
          : 'Nieuwe verificatiemail aangevraagd. Controleer ook je spam.';
    } catch (_) {
      result = 'Verificatiemail kon niet worden aangevraagd. '
          'Probeer later opnieuw.';
    }
    if (!mounted) return;
    setState(() {
      busy = false;
      verified = confirmed;
      message = result;
    });
  }

  Future<void> check() async {
    if (busy) return;
    setState(() => busy = true);
    String result;
    bool confirmed = false;
    try {
      confirmed = await widget.onCheck();
      result = confirmed
          ? 'Je e-mailadres is bevestigd.'
          : 'Je e-mailadres is nog niet bevestigd. Open de link in je mail.';
    } catch (_) {
      result = 'Controleren is niet gelukt. Probeer opnieuw.';
    }
    if (!mounted) return;
    setState(() {
      busy = false;
      verified = confirmed;
      message = result;
    });
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(verified ? 'E-mailadres bevestigd' : 'Verifieer je e-mailadres'),
    content: Text(verified ? 'Je e-mailadres is bevestigd.' : message),
    actions: [
      if (!verified) ...[
        TextButton(
          onPressed: busy ? null : resend,
          child: const Text('Opnieuw versturen'),
        ),
        TextButton(
          onPressed: busy ? null : check,
          child: const Text('Ik heb bevestigd'),
        ),
      ],
      TextButton(
        onPressed: busy ? null : () => Navigator.pop(context),
        child: Text(verified ? 'Verder' : 'Later'),
      ),
    ],
  );
}
