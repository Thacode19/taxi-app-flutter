import 'package:flutter/material.dart';

import '../../services/auth_service.dart';
import '../../core/widgets/zizzr_wordmark.dart';
import 'admin_applications_screen.dart';
import 'admin_rides_screen.dart';
import 'admin_audit_screen.dart';

class AdminDashboard extends StatelessWidget {
  const AdminDashboard({super.key});

  static const _ink = Color(0xFF101820);
  static const _green = Color(0xFF15803D);

  void _open(BuildContext context, Widget screen) {
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => screen));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF3F5F8),
      appBar: AppBar(
        title: const ZizzrWordmark(fontSize: 28),
        actions: [
          IconButton(
            tooltip: 'Uitloggen',
            icon: const Icon(Icons.logout),
            onPressed: () => AuthService().logout(),
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Container(
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                color: _ink,
                borderRadius: BorderRadius.circular(24),
              ),
              child: const Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'ZIZZR MANAGEMENT',
                    style: TextStyle(
                      color: Color(0xFF4ADE80),
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      letterSpacing: 1.5,
                    ),
                  ),
                  SizedBox(height: 14),
                  Text(
                    'Welkom, beheerder',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 27,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  SizedBox(height: 8),
                  Text(
                    'Beheer jouw taxiplatform.',
                    style: TextStyle(color: Colors.white70, fontSize: 15),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 28),
            const Text(
              'Platformbeheer',
              style: TextStyle(
                fontSize: 21,
                fontWeight: FontWeight.w800,
                color: _ink,
              ),
            ),
            const SizedBox(height: 14),
            _menuCard(
              context,
              icon: Icons.local_taxi_outlined,
              title: 'Actieve ritten',
              subtitle: 'Bekijk en beheer lopende ritten',
              screen: const AdminRidesScreen(),
            ),
            _menuCard(
              context,
              icon: Icons.person_add_alt_1_outlined,
              title: 'Chauffeursaanmeldingen',
              subtitle: 'Beoordeel nieuwe chauffeurs',
              screen: const AdminApplicationsScreen(),
            ),
            _menuCard(
              context,
              icon: Icons.verified_user_outlined,
              title: 'Auditlog',
              subtitle: 'Bekijk administratieve handelingen',
              screen: const AdminAuditScreen(),
            ),
            const SizedBox(height: 24),
            const Center(
              child: Text(
                'Zizzr Management | Futtech',
                style: TextStyle(color: Colors.black45, fontSize: 12),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _menuCard(
    BuildContext context, {
    required IconData icon,
    required String title,
    required String subtitle,
    required Widget screen,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Card(
        color: Colors.white,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: const BorderSide(color: Color(0xFFE1E5EA)),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: () => _open(context, screen),
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: const Color(0xFFE8F5EC),
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Icon(icon, color: _green, size: 26),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title,
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                          color: _ink,
                        ),
                      ),
                      const SizedBox(height: 5),
                      Text(
                        subtitle,
                        style: const TextStyle(
                          fontSize: 13,
                          color: Colors.black54,
                        ),
                      ),
                    ],
                  ),
                ),
                const Icon(Icons.chevron_right, color: _green),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
