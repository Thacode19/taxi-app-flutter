import 'package:flutter/material.dart';
import '../../core/widgets/zizzr_account_page.dart';
import '../../services/auth_service.dart';
import './register_screen.dart';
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

    Navigator.popUntil(context, (route) => route.isFirst);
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
