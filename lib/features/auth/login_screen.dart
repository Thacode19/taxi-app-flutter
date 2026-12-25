import 'package:flutter/material.dart';
import '../../core/widgets/zizzr_account_page.dart';
import '../../services/auth_service.dart';
import './register_screen.dart';
import 'email_verification_dialog.dart';
import '../driver/driver_register_screen.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final AuthService auth = AuthService();

  final TextEditingController emailController = TextEditingController();
  final TextEditingController passwordController = TextEditingController();

  bool isLoading = false;
  final _form = GlobalKey<FormState>();

  Future<void> loginUser() async {
    if (isLoading || !(_form.currentState?.validate() ?? false)) return;
    FocusScope.of(context).unfocus();
    setState(() => isLoading = true);

    String? result;
    try {
      result = await auth.login(
        email: emailController.text.trim(),
        password: passwordController.text.trim(),
      );
    } catch (_) {
      result = 'Er ging iets mis. Probeer opnieuw.';
    }

    if (!mounted) return;

    setState(() => isLoading = false);

    if (result != null) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(result)));
      return;
    }

    if (auth.currentUser?.emailVerified == false) {
      await showEmailVerificationDialog(context, auth);
      if (!mounted) return;
    }
    Navigator.popUntil(context, (route) => route.isFirst);
  }

  Future<void> resetPassword() async {
    if (isLoading) return;
    final email = emailController.text.trim();
    if (email.isEmpty || !email.contains('@')) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Vul eerst je e-mailadres in.')),
      );
      return;
    }
    FocusScope.of(context).unfocus();
    setState(() => isLoading = true);
    String message;
    try {
      await auth.sendPasswordReset(email);
      message = 'Als er een account bestaat, ontvang je een resetmail. '
          'Controleer ook je spam.';
    } catch (_) {
      message = 'Resetmail kon niet worden aangevraagd. Probeer later opnieuw.';
    }
    if (!mounted) return;
    setState(() => isLoading = false);
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message)),
    );
  }

  @override
  void dispose() {
    emailController.dispose();
    passwordController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ZizzrAccountPage(
    heading: 'Welkom bij Zizzr',
    subtitle: 'Log in om verder te gaan.',
    children: [
      Form(
        key: _form,
        child: Column(
          children: [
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
            zButton('Inloggen', isLoading, loginUser),
          ],
        ),
      ),
      TextButton(
        onPressed: isLoading ? null : resetPassword,
        child: const Text('Wachtwoord vergeten?'),
      ),
      const SizedBox(height: 12),
      OutlinedButton(
        onPressed: isLoading
            ? null
            : () => Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const RegisterScreen()),
              ),
        child: const Text('Registreren als passagier'),
      ),
      const SizedBox(height: 12),
      OutlinedButton(
        onPressed: isLoading
            ? null
            : () => Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const DriverRegisterScreen()),
              ),
        child: const Text('Registreren als chauffeur'),
      ),
    ],
  );
}
