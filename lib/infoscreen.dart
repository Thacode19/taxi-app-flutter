import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'core/widgets/zizzr_account_page.dart';

class TestScreen extends StatelessWidget {
  const TestScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final user = FirebaseAuth.instance.currentUser;
    if (user == null) {
      return const Scaffold(body: Center(child: Text('Niet ingelogd')));
    }
    return StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
      stream: FirebaseFirestore.instance
          .collection('users')
          .doc(user.uid)
          .snapshots(),
      builder: (context, snap) {
        final data = snap.data?.data();
        return ZizzrAccountPage(
          heading: 'Mijn profiel',
          subtitle: 'Je persoonlijke gegevens',
          children: [
            if (snap.hasError)
              const Text('Profiel kon niet worden geladen.')
            else if (!snap.hasData)
              const Center(child: CircularProgressIndicator())
            else if (data == null)
              const Text('Geen profiel gevonden.')
            else ...[
              const CircleAvatar(
                radius: 32,
                backgroundColor: Color(0xFFE1F0E8),
                child: Icon(Icons.person, color: zInk),
              ),
              ListTile(
                title: const Text('Naam'),
                subtitle: Text('${data['name'] ?? "—"}'),
              ),
              ListTile(
                title: const Text('E-mailadres'),
                subtitle: Text('${data['email'] ?? user.email ?? "—"}'),
              ),
              ListTile(
                title: const Text('Telefoonnummer'),
                subtitle: Text('${data['phone'] ?? "—"}'),
              ),
            ],
            const SizedBox(height: 24),
            OutlinedButton(
              onPressed: () async {
                try {
                  await FirebaseAuth.instance.signOut();
                  if (!context.mounted) return;
                  Navigator.of(context).popUntil((route) => route.isFirst);
                } catch (_) {
                  if (!context.mounted) return;
                  ScaffoldMessenger.of(context).showSnackBar(
                    const SnackBar(
                      content: Text('Uitloggen mislukt. Probeer opnieuw.'),
                    ),
                  );
                }
              },
              child: const Text('Uitloggen'),
            ),
          ],
        );
      },
    );
  }
}
