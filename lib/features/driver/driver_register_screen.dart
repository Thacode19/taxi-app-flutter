import 'package:flutter/material.dart';
import '../../core/widgets/zizzr_account_page.dart';
import '../../services/auth_service.dart';
import '../auth/email_verification_dialog.dart';

class DriverRegisterScreen extends StatefulWidget {
  const DriverRegisterScreen({super.key});

  @override
  State<DriverRegisterScreen> createState() => _DriverRegisterScreenState();
}

class _DriverRegisterScreenState extends State<DriverRegisterScreen> {
  final auth = AuthService();

  final name = TextEditingController();
  final email = TextEditingController();
  final password = TextEditingController();
  final phone = TextEditingController();
  final vehicle = TextEditingController();
  final licenseNumber = TextEditingController();
  final plateNumber = TextEditingController();

  bool loading = false;
  final _form = GlobalKey<FormState>();

  Future<void> register() async {
    if (loading || !(_form.currentState?.validate() ?? false)) return;
    FocusScope.of(context).unfocus();
    setState(() => loading = true);

    String? result;
    try {
      result = await auth.registerDriver(
        name: name.text.trim(),
        email: email.text.trim(),
        password: password.text.trim(),
        phone: phone.text.trim(),
        vehicle: vehicle.text.trim(),
        licenseNumber: licenseNumber.text.trim(),
        plateNumber: plateNumber.text.trim(),
      );
    } catch (_) {
      result = 'Er ging iets mis. Probeer opnieuw.';
    }

    // A mail delivery failure must not be reported as a failed account creation.
    final verificationMessage = result == null
        ? await sendInitialVerification(auth)
        : null;

    if (!mounted) return;
    setState(() => loading = false);

    if (result == null) {
      await showEmailVerificationDialog(
        context,
        auth,
        initialMessage: verificationMessage,
      );
      if (!mounted) return;
      Navigator.pop(context);
    } else {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(result)));
    }
  }

  @override
  void dispose() {
    name.dispose();
    email.dispose();
    password.dispose();
    phone.dispose();
    vehicle.dispose();
    licenseNumber.dispose();
    plateNumber.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ZizzrAccountPage(
    heading: 'Word Zizzr-chauffeur',
    subtitle: 'Je gegevens worden eerst beoordeeld.',
    children: [
      Form(
        key: _form,
        child: Column(
          children: [
            ZizzrField(
              label: 'Naam',
              controller: name,
              keyboard: TextInputType.text,
            ),
            ZizzrField(
              label: 'E-mailadres',
              controller: email,
              keyboard: TextInputType.emailAddress,
            ),
            ZizzrField(label: 'Wachtwoord', controller: password, secret: true),
            ZizzrField(
              label: 'Telefoonnummer',
              controller: phone,
              keyboard: TextInputType.phone,
            ),
            ZizzrField(
              label: 'Voertuig',
              controller: vehicle,
              keyboard: TextInputType.text,
            ),
            ZizzrField(
              label: 'Rijbewijsnummer',
              controller: licenseNumber,
              keyboard: TextInputType.text,
            ),
            ZizzrField(
              label: 'Kenteken',
              controller: plateNumber,
              keyboard: TextInputType.text,
            ),
            zButton('Registreren', loading, register),
          ],
        ),
      ),
    ],
  );
}
