import 'package:flutter/material.dart';
import '../../core/widgets/zizzr_account_page.dart';
import '../../services/auth_service.dart';
import 'email_verification_dialog.dart';

class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> {
  final AuthService auth = AuthService();

  final TextEditingController nameController = TextEditingController();
  final TextEditingController phoneController = TextEditingController();
  final TextEditingController emailController = TextEditingController();
  final TextEditingController passwordController = TextEditingController();

  bool isLoading = false;
  final _form = GlobalKey<FormState>();

  Future<void> registerUser() async {
    if (isLoading || !(_form.currentState?.validate() ?? false)) return;
    FocusScope.of(context).unfocus();
    setState(() => isLoading = true);

    String? result;
    try {
      result = await auth.registerPassenger(
        name: nameController.text,
        phone: phoneController.text,
        email: emailController.text,
        password: passwordController.text,
      );
    } catch (_) {
      result = 'Er ging iets mis. Probeer opnieuw.';
    }

    // A mail delivery failure must not be reported as a failed account creation.
    final verificationMessage = result == null
        ? await sendInitialVerification(auth)
        : null;

    if (!mounted) return;
    setState(() => isLoading = false);

    if (result == null) {
      await showEmailVerificationDialog(
        context,
        auth,
        initialMessage: verificationMessage,
      );
      if (!mounted) return;
      Navigator.pop(context); // terug naar login/map flow
    } else {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(result)));
    }
  }

  @override
  void dispose() {
    nameController.dispose();
    phoneController.dispose();
    emailController.dispose();
    passwordController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ZizzrAccountPage(
    heading: 'Maak je account',
    subtitle: 'Bestel eenvoudig een rit met Zizzr.',
    children: [
      Form(
        key: _form,
        child: Column(
          children: [
            ZizzrField(
              label: 'Naam',
              controller: nameController,
              keyboard: TextInputType.text,
            ),
            ZizzrField(
              label: 'Telefoonnummer',
              controller: phoneController,
              keyboard: TextInputType.phone,
            ),
            ZizzrField(
              label: 'E-mailadres',
              controller: emailController,
              keyboard: TextInputType.emailAddress,
            ),
            ZizzrField(
              label: 'Wachtwoord',
              controller: passwordController,
              secret: true,
            ),
            zButton('Registreren', isLoading, registerUser),
          ],
        ),
      ),
    ],
  );
}
