import 'dart:async';
import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../services/driver_update_service.dart';
import '../../services/zizzr_api_service.dart';
import '../../services/notification_service.dart';
import 'driver_ride_control.dart';
import 'ride_detail_screen.dart';
import 'driver_history.dart';
import '../../core/theme/zizzr_theme.dart';
import '../../core/widgets/zizzr_wordmark.dart';
import '../../services/zizzr_map_service.dart';

class DriverRequestScreen extends StatefulWidget {
  final String driverId;

  const DriverRequestScreen({super.key, required this.driverId});

  @override
  State<DriverRequestScreen> createState() => _DriverRequestScreenState();
}

class _DriverRequestScreenState extends State<DriverRequestScreen> {
  bool isCheckingRide = true;

  final Map<String, String> _addressCache = {};

  StreamSubscription<QuerySnapshot>? _newRideSub;
  bool _isFirstRideSnapshot = true;
  StreamSubscription<DocumentSnapshot<Map<String, dynamic>>>? _policySub;
  DriverUpdatePolicy? _updatePolicy;
  int? _installedBuild;
  bool _versionCheckFailed = false;
  bool _changingOnline = false;

  bool get _requiresUpdate =>
      _updatePolicy?.requiredFor(_installedBuild) ?? false;

  Future<void> _listenForDriverUpdates() async {
    try {
      _installedBuild = await DriverUpdateService.installedBuild();
      if (!mounted) return;
      _policySub = FirebaseFirestore.instance
          .collection('appConfig')
          .doc('driverAndroid')
          .snapshots()
          .listen((snapshot) {
            if (!mounted) return;
            try {
              final policy = DriverUpdatePolicy.fromData(snapshot.data());
              final wasRequired = _requiresUpdate;
              setState(() {
                _updatePolicy = policy;
                _versionCheckFailed = false;
              });
              if (_requiresUpdate && !wasRequired) {
                unawaited(_goOfflineForUpdate());
              }
            } on FormatException {
              setState(() {
                _versionCheckFailed = true;
                _updatePolicy = null;
              });
            }
          }, onError: (Object error) {
            if (!mounted) return;
            setState(() {
              _versionCheckFailed = true;
              _updatePolicy = null;
            });
          });
    } catch (e) {
      if (!mounted) return;
      setState(() => _versionCheckFailed = true);
    }
  }

  Future<void> _goOfflineForUpdate() async {
    try {
      await setOnline(false);
    } catch (e) {
      debugPrint('Offline zetten voor update mislukt: $e');
      // The API still rejects new ride acceptance from an outdated build.
    }
  }

  Future<void> _downloadUpdate() async {
    final uri = _updatePolicy?.downloadUrl;
    if (uri == null) return;
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {
      // Keep the driver in the dashboard if the browser could not be opened.
    }
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(content: Text('Download openen mislukt. Probeer opnieuw.')),
    );
  }

  Widget _updateBanner() {
    final policy = _updatePolicy;
    if (_versionCheckFailed) {
      return ListTile(
        leading: const Icon(Icons.warning_amber_rounded),
        title: const Text('Versiecontrole tijdelijk niet beschikbaar'),
        subtitle: const Text('Controleer je verbinding en probeer opnieuw.'),
        trailing: IconButton(
          tooltip: 'Opnieuw controleren',
          icon: const Icon(Icons.refresh),
          onPressed: () async {
            await _policySub?.cancel();
            if (!mounted) return;
            setState(() => _versionCheckFailed = false);
            await _listenForDriverUpdates();
          },
        ),
      );
    }
    if (policy == null || !policy.availableFor(_installedBuild)) {
      return const SizedBox.shrink();
    }
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              _requiresUpdate ? 'Update verplicht' : 'Nieuwe versie beschikbaar',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            Text(
              _requiresUpdate
                  ? 'Installeer de nieuwste Zizzr-app voordat je een nieuwe rit aanneemt.'
                  : 'Je kunt blijven rijden of de nieuwste versie installeren.',
            ),
            const SizedBox(height: 8),
            FilledButton.icon(
              onPressed: _downloadUpdate,
              icon: const Icon(Icons.download),
              label: const Text('Update downloaden'),
            ),
          ],
        ),
      ),
    );
  }

  @override
  void initState() {
    super.initState();
    _checkActiveRide();
    _listenForNewRides();
  }

  void _listenForNewRides() {
    _newRideSub = FirebaseFirestore.instance
        .collection('rides')
        .where('status', isEqualTo: 'searching')
        .orderBy('createdAt')
        .snapshots()
        .listen(
          (snap) {
            // De allereerste snapshot bevat altijd alle al-bestaande ritten
            // als 'added' — die willen we niet als nieuw melden.
            if (_isFirstRideSnapshot) {
              _isFirstRideSnapshot = false;
              return;
            }

            for (final change in snap.docChanges) {
              if (change.type == DocumentChangeType.added &&
                  _updatePolicy != null && !_requiresUpdate) {
                NotificationService().show(
                  title: "Nieuwe rit beschikbaar!",
                  body: "Er staat een rit klaar om te accepteren.",
                );
              }
            }
          },
          onError: (Object error) {
            debugPrint('Nieuwe ritten listener: $error');
          },
        );
  }

  @override
  void dispose() {
    _newRideSub?.cancel();
    _policySub?.cancel();
    super.dispose();
  }

  Future<String> getAddress(double lat, double lng) async {
    final key = '$lat,$lng';

    if (_addressCache.containsKey(key)) {
      return _addressCache[key]!;
    }

    try {
      final data = await ZizzrMapService.reverseAddress(
        latitude: lat,
        longitude: lng,
      );

      final address = data['address'];
      String readable = '';

      if (address != null) {
        final road =
            address['road'] ?? address['pedestrian'] ?? address['suburb'] ?? '';

        final house = address['house_number'] ?? '';

        readable = house.isNotEmpty ? '$road $house' : road;
      }

      if (readable.isEmpty) {
        readable = data['display_name'] ?? 'Onbekend adres';

        if (readable.length > 50) {
          readable = '${readable.substring(0, 50)}...';
        }
      }

      _addressCache[key] = readable;

      return readable;
    } catch (e) {
      debugPrint('Reverse geocode error: $e');
    }

    return '${lat.toStringAsFixed(4)}, ${lng.toStringAsFixed(4)}';
  }

  Future<void> setOnline(bool value) async {
    if (value) {
      if (_versionCheckFailed || _updatePolicy == null || _requiresUpdate) {
        throw ZizzrApiException(426, 'Controleer eerst of je Zizzr moet bijwerken.');
      }
      await ZizzrApiService.post('/api/rides/driver-availability', {
        'isOnline': true,
        'appBuild': _installedBuild,
      });
      return;
    }
    // Going offline and logging out must work even when an update is required.
    await FirebaseFirestore.instance
        .collection('users')
        .doc(widget.driverId)
        .update({
          'isOnline': value,
          'lastActive': FieldValue.serverTimestamp(),
        });
  }

  Future<void> logout(BuildContext context) async {
    try {
      await setOnline(false);
      await FirebaseAuth.instance.signOut();

      if (!context.mounted) return;

      Navigator.popUntil(context, (route) => route.isFirst);
    } catch (e) {
      debugPrint('Driver logout error: $e');

      if (!context.mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Uitloggen mislukt. Probeer opnieuw.')),
      );
    }
  }

  Future<void> _checkActiveRide() async {
    final rides = await FirebaseFirestore.instance
        .collection('rides')
        .where('driverId', isEqualTo: widget.driverId)
        .where('status', whereIn: ['accepted', 'arrived', 'started'])
        .limit(1)
        .get();

    if (rides.docs.isNotEmpty && mounted) {
      Navigator.pushReplacement(
        context,
        MaterialPageRoute(
          builder: (_) => DriverRideControlScreen(
            rideId: rides.docs.first.id,
            driverId: widget.driverId,
          ),
        ),
      );
      return;
    }

    if (mounted) {
      setState(() => isCheckingRide = false);
      unawaited(_listenForDriverUpdates());
    }
  }

  Widget _statCard({
    required String label,
    required String value,
    required IconData icon,
    required Color color,
  }) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: ZizzrColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: color, size: 26),
          const SizedBox(height: 12),
          Text(label, style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 6),
          Text(value, style: Theme.of(context).textTheme.titleLarge),
        ],
      ),
    );
  }

  Widget _emptyState({required bool isOnline}) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 88,
              height: 88,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: ZizzrColors.success.withValues(alpha: 0.10),
              ),
              child: Icon(
                isOnline ? Icons.radar_rounded : Icons.directions_car_outlined,
                size: 44,
                color: ZizzrColors.success,
              ),
            ),
            const SizedBox(height: 18),
            Text(
              isOnline
                  ? 'Wachten op ritaanvragen'
                  : 'Je bent momenteel offline',
              style: Theme.of(context).textTheme.titleMedium,
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 8),
            Text(
              isOnline
                  ? 'Nieuwe ritaanvragen verschijnen automatisch hier.'
                  : 'Ga online wanneer je klaar bent om te rijden.',
              style: Theme.of(context).textTheme.bodySmall,
              textAlign: TextAlign.center,
            ),
          ],
        ),
      ),
    );
  }

  void _openHistory() {
    Navigator.push(
      context,
      MaterialPageRoute(builder: (_) => const DriverHistoryScreen()),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (isCheckingRide) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }

    final userDoc = FirebaseFirestore.instance
        .collection('users')
        .doc(widget.driverId);

    return Scaffold(
      appBar: AppBar(
        automaticallyImplyLeading: false,
        title: Row(
          children: [
            const ZizzrWordmark(),
            const SizedBox(width: 10),
            Text('Driver', style: Theme.of(context).textTheme.bodySmall),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Verdiensten & ritten',
            icon: const Icon(Icons.account_balance_wallet_outlined),
            onPressed: _openHistory,
          ),
          IconButton(
            tooltip: 'Uitloggen',
            onPressed: () => logout(context),
            icon: const Icon(Icons.logout_rounded),
          ),
        ],
      ),
      body: StreamBuilder<DocumentSnapshot>(
        stream: userDoc.snapshots(),
        builder: (context, userSnap) {
          if (!userSnap.hasData) {
            return const Center(child: CircularProgressIndicator());
          }

          final userData = userSnap.data!.data() as Map<String, dynamic>?;

          if (userData == null) {
            return const Center(
              child: Text('Chauffeursprofiel niet gevonden.'),
            );
          }

          final storedOnline = userData['isOnline'] == true;
          final isOnline = storedOnline && _updatePolicy != null && !_requiresUpdate;

          final name = userData['name'] as String? ?? 'Chauffeur';

          final earnings = (userData['earnings'] as num?)?.toDouble() ?? 0.0;

          final ratingSum = (userData['ratingSum'] as num?)?.toDouble() ?? 0.0;

          final ratingCount = (userData['ratingCount'] as num?)?.toInt() ?? 0;

          final averageRating = ratingCount > 0
              ? ratingSum / ratingCount
              : null;

          return Column(
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Chauffeursdashboard',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Hallo, $name!',
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                    const SizedBox(height: 16),
                    _updateBanner(),

                    Container(
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: ZizzrColors.primary,
                        borderRadius: BorderRadius.circular(22),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Container(
                                width: 10,
                                height: 10,
                                decoration: BoxDecoration(
                                  shape: BoxShape.circle,
                                  color: isOnline
                                      ? Colors.greenAccent
                                      : Colors.grey,
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Text(
                                  _requiresUpdate
                                      ? 'Update verplicht'
                                      : isOnline
                                      ? 'Je bent online'
                                      : 'Je bent offline',
                                  style: const TextStyle(
                                    color: Colors.white,
                                    fontSize: 17,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                              Switch(
                                value: storedOnline,
                                activeThumbColor: Colors.white,
                                activeTrackColor: ZizzrColors.success,
                                onChanged: _changingOnline ||
                                        (!storedOnline && (_updatePolicy == null ||
                                            _requiresUpdate || _versionCheckFailed))
                                    ? null
                                    : (value) async {
                                        setState(() => _changingOnline = true);
                                        try {
                                          await setOnline(value);
                                        } catch (e) {
                                          if (!mounted) return;
                                          ScaffoldMessenger.of(this.context).showSnackBar(
                                            SnackBar(content: Text(e is ZizzrApiException
                                                ? e.message
                                                : 'Status wijzigen mislukt.')),
                                          );
                                        } finally {
                                          if (mounted) setState(() => _changingOnline = false);
                                        }
                                      },
                              ),
                            ],
                          ),
                          Text(
                            isOnline
                                ? 'Je bent beschikbaar voor nieuwe ritten.'
                                : 'Ga online om ritten te ontvangen.',
                            style: const TextStyle(
                              color: Colors.white70,
                              fontSize: 13,
                            ),
                          ),
                        ],
                      ),
                    ),

                    const SizedBox(height: 14),

                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: _statCard(
                            label: 'Totale inkomsten',
                            value: 'SRD ${earnings.toStringAsFixed(2)}',
                            icon: Icons.account_balance_wallet_outlined,
                            color: ZizzrColors.success,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: _statCard(
                            label: 'Beoordeling',
                            value: averageRating == null
                                ? 'Nog geen'
                                : '${averageRating.toStringAsFixed(1)} / 5',
                            icon: Icons.star_rounded,
                            color: ZizzrColors.warning,
                          ),
                        ),
                      ],
                    ),

                    const SizedBox(height: 14),

                    OutlinedButton.icon(
                      onPressed: _openHistory,
                      icon: const Icon(Icons.history_rounded),
                      label: const Text('Mijn ritten'),
                      style: OutlinedButton.styleFrom(
                        minimumSize: const Size(double.infinity, 48),
                      ),
                    ),

                    const SizedBox(height: 20),

                    Text(
                      'Beschikbare ritten',
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                  ],
                ),
              ),

              Expanded(
                child: !isOnline
                    ? _emptyState(isOnline: false)
                    : StreamBuilder<QuerySnapshot>(
                        stream: FirebaseFirestore.instance
                            .collection('rides')
                            .where('status', isEqualTo: 'searching')
                            .orderBy('createdAt')
                            .snapshots(),
                        builder: (context, snap) {
                          if (snap.hasError) {
                            return const Center(
                              child: Text(
                                'Je hebt momenteel geen toegang tot beschikbare ritten.',
                                textAlign: TextAlign.center,
                              ),
                            );
                          }

                          if (!snap.hasData) {
                            return const Center(
                              child: CircularProgressIndicator(),
                            );
                          }

                          final docs = snap.data!.docs;

                          if (docs.isEmpty) {
                            return _emptyState(isOnline: true);
                          }

                          return ListView.builder(
                            itemCount: docs.length,
                            itemBuilder: (context, i) {
                              final ride = docs[i];
                              final data = ride.data() as Map<String, dynamic>;

                              final km = ((data['distanceKm'] ?? 0) as num)
                                  .toDouble()
                                  .toStringAsFixed(2);
                              final price = (data['price'] as num?)?.toDouble();
                              final pickup = data['pickup'] as GeoPoint?;
                              final destination =
                                  data['destination'] as GeoPoint?;

                              return Card(
                                margin: const EdgeInsets.all(10),
                                child: InkWell(
                                  borderRadius: BorderRadius.circular(12),
                                  onTap: () {
                                    Navigator.push(
                                      context,
                                      MaterialPageRoute(
                                        builder: (_) => RideDetailScreen(
                                          rideId: ride.id,
                                          driverId: widget.driverId,
                                        ),
                                      ),
                                    );
                                  },
                                  child: Padding(
                                    padding: const EdgeInsets.all(12),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          children: [
                                            Expanded(
                                              child: Column(
                                                crossAxisAlignment:
                                                    CrossAxisAlignment.start,
                                                children: [
                                                  Text(
                                                    'Zizzr Standard',
                                                    style: Theme.of(
                                                      context,
                                                    ).textTheme.titleMedium,
                                                  ),
                                                  const SizedBox(height: 4),
                                                  Text(
                                                    '$km km',
                                                    style: Theme.of(
                                                      context,
                                                    ).textTheme.bodySmall,
                                                  ),
                                                ],
                                              ),
                                            ),
                                            Column(
                                              crossAxisAlignment:
                                                  CrossAxisAlignment.end,
                                              children: [
                                                Text(
                                                  price == null
                                                      ? 'Onbekend'
                                                      : 'SRD ${price.toStringAsFixed(2)}',
                                                  style: const TextStyle(
                                                    color: ZizzrColors.success,
                                                    fontSize: 18,
                                                    fontWeight: FontWeight.w800,
                                                  ),
                                                ),
                                                const Text(
                                                  'Geschatte ritprijs',
                                                  style: TextStyle(
                                                    fontSize: 11,
                                                  ),
                                                ),
                                              ],
                                            ),
                                            const SizedBox(width: 8),
                                            const Icon(
                                              Icons.chevron_right_rounded,
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 8),

                                        if (pickup != null)
                                          FutureBuilder<String>(
                                            future: getAddress(
                                              pickup.latitude,
                                              pickup.longitude,
                                            ),
                                            builder: (context, snap) {
                                              final address =
                                                  snap.data ?? 'Adres laden...';
                                              return Row(
                                                children: [
                                                  const Icon(
                                                    Icons.person_pin_circle,
                                                    color: Colors.blue,
                                                    size: 18,
                                                  ),
                                                  const SizedBox(width: 6),
                                                  Expanded(
                                                    child: Text(
                                                      address,
                                                      style: const TextStyle(
                                                        fontSize: 13,
                                                      ),
                                                      overflow:
                                                          TextOverflow.ellipsis,
                                                    ),
                                                  ),
                                                ],
                                              );
                                            },
                                          ),

                                        const SizedBox(height: 4),

                                        if (destination != null)
                                          FutureBuilder<String>(
                                            future: getAddress(
                                              destination.latitude,
                                              destination.longitude,
                                            ),
                                            builder: (context, snap) {
                                              final address =
                                                  snap.data ?? 'Adres laden...';
                                              return Row(
                                                children: [
                                                  const Icon(
                                                    Icons.location_on,
                                                    color: Colors.red,
                                                    size: 18,
                                                  ),
                                                  const SizedBox(width: 6),
                                                  Expanded(
                                                    child: Text(
                                                      address,
                                                      style: const TextStyle(
                                                        fontSize: 13,
                                                      ),
                                                      overflow:
                                                          TextOverflow.ellipsis,
                                                    ),
                                                  ),
                                                ],
                                              );
                                            },
                                          ),
                                      ],
                                    ),
                                  ),
                                ),
                              );
                            },
                          );
                        },
                      ),
              ),
            ],
          );
        },
      ),
    );
  }
}
