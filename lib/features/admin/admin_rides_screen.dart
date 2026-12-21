import 'package:flutter/material.dart';
import '../../services/zizzr_api_service.dart';

class AdminRidesScreen extends StatefulWidget {
  const AdminRidesScreen({super.key});

  @override
  State<AdminRidesScreen> createState() => _AdminRidesScreenState();
}

class _AdminRidesScreenState extends State<AdminRidesScreen> {
  static const _green = Color(0xFF15803D);

  late Future<Map<String, dynamic>> _future;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _future = ZizzrApiService.getActiveAdminRides();
  }

  Future<void> _refresh() async {
    final future = ZizzrApiService.getActiveAdminRides();
    setState(() {
      _future = future;
    });

    try {
      await future;
    } catch (_) {
      // FutureBuilder toont de foutmelding.
    }
  }

  String _statusLabel(String status) {
    return switch (status) {
      'searching' => 'Zoekt chauffeur',
      'accepted' => 'Geaccepteerd',
      'arrived' => 'Chauffeur gearriveerd',
      'started' => 'Rit onderweg',
      _ => status,
    };
  }

  Future<void> _cancel(Map<String, dynamic> ride) async {
    if (_busy) return;

    String input = '';

    final reason = await showDialog<String>(
      context: context,
      builder: (dialogContext) {
        return StatefulBuilder(
          builder: (context, setDialogState) {
            final valid =
                input.trim().length >= 5 && input.trim().length <= 500;

            return AlertDialog(
              title: const Text('Rit annuleren?'),
              content: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    const Text(
                      'Controleer eerst de situatie met de betrokken '
                      'passagier en chauffeur. Deze actie wordt geregistreerd.',
                    ),
                    const SizedBox(height: 16),
                    TextField(
                      maxLength: 500,
                      maxLines: 4,
                      onChanged: (value) {
                        setDialogState(() => input = value);
                      },
                      decoration: const InputDecoration(
                        labelText: 'Reden van annulering',
                        helperText: 'Minimaal 5 tekens',
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ],
                ),
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(dialogContext),
                  child: const Text('Terug'),
                ),
                FilledButton(
                  style: FilledButton.styleFrom(
                    backgroundColor: Colors.red.shade700,
                  ),
                  onPressed: valid
                      ? () => Navigator.pop(dialogContext, input.trim())
                      : null,
                  child: const Text('Bevestigen'),
                ),
              ],
            );
          },
        );
      },
    );

    if (!mounted || reason == null) return;

    setState(() => _busy = true);

    try {
      await ZizzrApiService.adminCancelRide(
        rideId: ride['id'].toString(),
        reason: reason,
        expectedStatus: ride['status'].toString(),
      );

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Rit succesvol geannuleerd.'),
          backgroundColor: _green,
        ),
      );

      await _refresh();
    } catch (error) {
      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('$error Controleer de actuele ritstatus.'),
          backgroundColor: Colors.red.shade700,
        ),
      );

      await _refresh();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFFF3F5F8),
      appBar: AppBar(
        title: const Text('Actieve ritten'),
        actions: [
          IconButton(
            tooltip: 'Vernieuwen',
            onPressed: _busy ? null : _refresh,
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
                    const SizedBox(height: 16),
                    OutlinedButton(
                      onPressed: _refresh,
                      child: const Text('Opnieuw proberen'),
                    ),
                  ],
                ),
              ),
            );
          }

          final rides = (snapshot.data?['rides'] as List? ?? [])
              .whereType<Map<String, dynamic>>()
              .toList();

          return RefreshIndicator(
            onRefresh: _refresh,
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              padding: const EdgeInsets.all(16),
              children: [
                Text(
                  '${rides.length} actieve ritten',
                  style: Theme.of(context).textTheme.headlineSmall,
                ),
                const SizedBox(height: 12),
                if (snapshot.data?['truncated'] == true)
                  const Text('Maximaal 100 ritten weergegeven.'),
                if (rides.isEmpty)
                  const Padding(
                    padding: EdgeInsets.all(32),
                    child: Center(child: Text('Geen actieve ritten.')),
                  ),
                for (final ride in rides)
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _statusLabel(ride['status'].toString()),
                            style: const TextStyle(
                              color: _green,
                              fontWeight: FontWeight.bold,
                              fontSize: 17,
                            ),
                          ),
                          const SizedBox(height: 10),
                          SelectableText('Rit-ID: ${ride['id']}'),
                          SelectableText(
                            'Passagier: ${ride['passengerId'] ?? '-'}',
                          ),
                          Text('Chauffeur: ${ride['driverName'] ?? '-'}'),
                          SelectableText(
                            'Chauffeur-ID: ${ride['driverId'] ?? '-'}',
                          ),
                          const Divider(),
                          Text('Geschatte prijs: SRD ${ride['price'] ?? '-'}'),
                          Text('Afstand: ${ride['distanceKm'] ?? '-'} km'),
                          Text(
                            'Geregistreerde wachttijd: '
                            '${ride['totalWaitSeconds'] ?? 0} sec',
                          ),
                          if (ride['canCancel'] == true) ...[
                            const SizedBox(height: 12),
                            OutlinedButton.icon(
                              onPressed: _busy ? null : () => _cancel(ride),
                              icon: const Icon(Icons.cancel_outlined),
                              label: const Text('Rit annuleren'),
                              style: OutlinedButton.styleFrom(
                                foregroundColor: Colors.red.shade700,
                              ),
                            ),
                          ],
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
