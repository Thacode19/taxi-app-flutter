import 'package:flutter/material.dart';
import '../../services/zizzr_api_service.dart';

class AdminAuditScreen extends StatefulWidget {
  const AdminAuditScreen({super.key});

  @override
  State<AdminAuditScreen> createState() => _AdminAuditScreenState();
}

class _AdminAuditScreenState extends State<AdminAuditScreen> {
  late Future<Map<String, dynamic>> _future;

  @override
  void initState() {
    super.initState();
    _future = ZizzrApiService.getAdminAuditLogs();
  }

  Future<void> _refresh() async {
    final future = ZizzrApiService.getAdminAuditLogs();
    setState(() {
      _future = future;
    });

    try {
      await future;
    } catch (_) {
      // FutureBuilder toont de foutmelding.
    }
  }

  String _date(dynamic value) {
    if (value is! num) return 'Onbekende datum';

    final date = DateTime.fromMillisecondsSinceEpoch(value.toInt()).toLocal();

    return date.toString().split('.').first;
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF3F5F8),
      appBar: AppBar(
        title: const Text('Auditlog'),
        actions: [
          IconButton(
            tooltip: 'Vernieuwen',
            onPressed: _refresh,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: FutureBuilder<Map<String, dynamic>>(
        future: _future,
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }

          if (snapshot.hasError) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text('${snapshot.error}'),
                    OutlinedButton(
                      onPressed: _refresh,
                      child: const Text('Opnieuw proberen'),
                    ),
                  ],
                ),
              ),
            );
          }

          final logs = (snapshot.data?['logs'] as List? ?? [])
              .whereType<Map<String, dynamic>>()
              .toList();

          return RefreshIndicator(
            onRefresh: _refresh,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(16),
              children: [
                Text(
                  'Administratieve handelingen',
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                const SizedBox(height: 8),
                const Text('Laatste 50 geregistreerde handelingen.'),
                const SizedBox(height: 12),
                if (logs.isEmpty)
                  const Padding(
                    padding: EdgeInsets.all(32),
                    child: Center(child: Text('Nog geen auditlogs.')),
                  ),
                for (final log in logs)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Row(
                            children: [
                              Icon(
                                Icons.verified_user_outlined,
                                color: Color(0xFF15803D),
                              ),
                              SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  'Administratieve handeling',
                                  style: TextStyle(fontWeight: FontWeight.bold),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 8),
                          Text(_date(log['createdAt'])),
                          const Divider(),
                          Text(
                            log['action'] == 'ride_cancelled'
                                ? 'Rit geannuleerd'
                                : '${log['action']}',
                          ),
                          SelectableText('Rit: ${log['rideId'] ?? '-'}'),
                          SelectableText('Admin: ${log['adminId'] ?? '-'}'),
                          Text(
                            'Status: ${log['previousStatus']} '
                            'naar ${log['newStatus']}',
                          ),
                          const SizedBox(height: 8),
                          Text('Reden: ${log['reason'] ?? '-'}'),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }
}
