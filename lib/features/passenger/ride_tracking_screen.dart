import '../../services/zizzr_tile_config.dart';
import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'dart:async';

import '../../services/notification_service.dart';
import '../../utils/fare_calculator.dart';
//import 'package:cloud_functions/cloud_functions.dart';
import 'package:taxi_passenger/services/zizzr_api_service.dart';
import '../../core/theme/zizzr_theme.dart';
import '../../core/widgets/zizzr_wordmark.dart';
import '../../core/widgets/zizzr_ride_status.dart';
import '../../core/widgets/zizzr_driver_card.dart';
import '../../services/zizzr_map_service.dart';

class RideTrackingScreen extends StatefulWidget {
  final String rideId;

  const RideTrackingScreen({super.key, required this.rideId});

  @override
  State<RideTrackingScreen> createState() => _RideTrackingScreenState();
}

class _RideTrackingScreenState extends State<RideTrackingScreen> {
  final MapController mapController = MapController();

  bool firstMoveDone = false;
  List<LatLng> routePoints = [];
  String? lastRouteKey;

  int selectedStars = 0;
  final commentController = TextEditingController();
  bool submittingRating = false;
  bool isCancelling = false;
  String? _lastNotifiedStatus;
  bool _isFirstStatusUpdate = true;

  Timer? _tickTimer;
  late final Stream<DocumentSnapshot<Map<String, dynamic>>> _rideStream;

  @override
  void initState() {
    super.initState();
    _rideStream = FirebaseFirestore.instance
        .collection('rides')
        .doc(widget.rideId)
        .snapshots();
    // Enkel voor het live bijwerken van de stopwatch-weergave (1x/sec).
    _tickTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  String _formatDuration(Duration d) {
    final minutes = d.inMinutes.remainder(60).toString().padLeft(2, '0');
    final seconds = d.inSeconds.remainder(60).toString().padLeft(2, '0');
    return "$minutes:$seconds";
  }

  void _notifyStatusChangeIfNeeded(String status) {
    if (_isFirstStatusUpdate) {
      _isFirstStatusUpdate = false;
      _lastNotifiedStatus = status;
      return;
    }

    if (status != _lastNotifiedStatus) {
      _lastNotifiedStatus = status;
      NotificationService().show(
        title: "Update over je rit",
        body: message(status),
      );
    }
  }

  Future<void> cancelPassengerRide() async {
    if (isCancelling) return;

    setState(() => isCancelling = true);

    try {
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (dialogContext) => AlertDialog(
          title: const Text('Rit annuleren?'),
          content: const Text(
            'Weet je zeker dat je deze rit wilt annuleren? '
            'Er worden geen annuleringskosten in rekening gebracht.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, false),
              child: const Text('Nee, behouden'),
            ),
            TextButton(
              onPressed: () => Navigator.pop(dialogContext, true),
              style: TextButton.styleFrom(foregroundColor: Colors.red),
              child: const Text('Ja, annuleren'),
            ),
          ],
        ),
      );

      if (!mounted || confirmed != true) return;

      await ZizzrApiService.cancelPassengerRide(rideId: widget.rideId);

      if (!mounted) return;

      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Je rit is geannuleerd.')));
    } on ZizzrApiException catch (e) {
      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message), backgroundColor: Colors.red),
      );
    } catch (e) {
      debugPrint('Passenger cancellation error: $e');

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Annuleren mislukt. Probeer opnieuw.')),
      );
    } finally {
      if (mounted) {
        setState(() => isCancelling = false);
      }
    }
  }

  Future<void> submitRating(String? driverId) async {
    if (selectedStars < 1 || selectedStars > 5 || submittingRating) {
      return;
    }

    setState(() => submittingRating = true);

    try {
      await ZizzrApiService.submitRideRating(
        rideId: widget.rideId,
        stars: selectedStars,
        comment: commentController.text.trim(),
      );

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Bedankt! Je beoordeling is verstuurd.'),
          backgroundColor: Colors.green,
        ),
      );
    } on ZizzrApiException catch (e) {
      debugPrint('Zizzr API error: ${e.statusCode} ${e.message}');

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.message), backgroundColor: Colors.red),
      );
    } catch (e) {
      debugPrint('Rating error: $e');

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Verbinding mislukt. Probeer opnieuw.'),
          backgroundColor: Colors.red,
        ),
      );
    } finally {
      if (mounted) {
        setState(() => submittingRating = false);
      }
    }
  }

  @override
  void dispose() {
    commentController.dispose();
    _tickTimer?.cancel();
    super.dispose();
  }

  // ===============================
  // ROUTE OPHALEN
  // ===============================
  DateTime? _lastRouteAttempt;
  bool _routeLoading = false;
  LatLng? _lastRouteDestination;

  Future<void> fetchRoute(LatLng start, LatLng end) async {
    final key =
        '${start.latitude},${start.longitude}-'
        '${end.latitude},${end.longitude}';

    if (key == lastRouteKey || _routeLoading) return;

    final now = DateTime.now();

    final destinationChanged = _lastRouteDestination != end;

    if (!destinationChanged &&
        _lastRouteAttempt != null &&
        now.difference(_lastRouteAttempt!).inSeconds < 15) {
      return;
    }

    _lastRouteAttempt = now;
    _lastRouteDestination = end;
    _routeLoading = true;

    try {
      final data = await ZizzrMapService.getRoute(
        pickupLatitude: start.latitude,
        pickupLongitude: start.longitude,
        destinationLatitude: end.latitude,
        destinationLongitude: end.longitude,
      );

      final points = ZizzrMapService.routePoints(data);

      if (!mounted) return;

      lastRouteKey = key;

      setState(() => routePoints = points);
    } catch (e) {
      debugPrint('Route error: $e');
    } finally {
      _routeLoading = false;
    }
  }

  // ===============================
  // STATUS → BERICHT
  // ===============================
  String message(String status) {
    switch (status) {
      case 'accepted':
        return "Chauffeur onderweg naar jou";
      case 'arrived':
        return "Chauffeur is gearriveerd!";
      case 'started':
        return "Rit gestart — onderweg naar bestemming";
      case 'completed':
        return "Rit voltooid";
      case 'cancelled':
        return "Rit geannuleerd";
      default:
        return "Even wachten...";
    }
  }

  // ===============================
  // STATUS → KLEUR
  // ===============================
  Color statusColor(String status) {
    switch (status) {
      case 'accepted':
        return Colors.blue;
      case 'arrived':
        return Colors.orange;
      case 'started':
        return Colors.green;
      case 'completed':
        return Colors.green;
      case 'cancelled':
        return Colors.red;
      default:
        return Colors.grey;
    }
  }

  Widget _receiptRow(String label, String value) {
    return Row(
      children: [
        Expanded(
          child: Text(label, style: Theme.of(context).textTheme.bodyMedium),
        ),
        const SizedBox(width: 12),
        Text(value, style: const TextStyle(fontWeight: FontWeight.w600)),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const ZizzrWordmark(),
        automaticallyImplyLeading: false,
      ),
      bottomNavigationBar: StreamBuilder<DocumentSnapshot>(
        stream: _rideStream,
        builder: (context, snapshot) {
          if (!snapshot.hasData || !snapshot.data!.exists) {
            return const SizedBox.shrink();
          }

          final data = snapshot.data!.data() as Map<String, dynamic>;
          final status = data['status'];

          if (status != 'searching') {
            return const SizedBox.shrink();
          }

          return SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
              child: SizedBox(
                height: 50,
                width: double.infinity,
                child: OutlinedButton.icon(
                  onPressed: isCancelling ? null : cancelPassengerRide,
                  icon: isCancelling
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.close),
                  label: Text(
                    isCancelling ? 'Bezig met annuleren...' : 'Rit annuleren',
                  ),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: Colors.red,
                    side: const BorderSide(color: Colors.red),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                ),
              ),
            ),
          );
        },
      ),

      body: StreamBuilder<DocumentSnapshot>(
        stream: _rideStream,
        builder: (context, snapshot) {
          if (!snapshot.hasData) {
            return const Center(child: CircularProgressIndicator());
          }

          if (!snapshot.data!.exists) {
            return const Center(child: Text("Ride niet gevonden"));
          }

          final data = snapshot.data!.data() as Map<String, dynamic>;
          final status = data['status'] as String? ?? '';
          _notifyStatusChangeIfNeeded(status);

          final pickup = data['pickup'] as GeoPoint?;
          final destination = data['destination'] as GeoPoint?;
          final driverLocation = data['driverLocation'];
          final driverId = data['driverId'] as String?;
          final driver = data['driverInfo'] is Map
              ? Map<String, dynamic>.from(data['driverInfo'] as Map)
              : <String, dynamic>{};

          final ratingCount = (driver['ratingCount'] as num?)?.toInt() ?? 0;

          final avgRating = (driver['averageRating'] as num?)?.toDouble();
          final liveDistanceKm = (data['liveDistanceKm'] as num?)?.toDouble();

          final finalPrice = (data['finalPrice'] as num?)?.toDouble();
          final waitCost = (data['waitCost'] as num?)?.toDouble();
          final isWaiting = data['isWaiting'] == true;
          final totalWaitSeconds =
              (data['totalWaitSeconds'] as num?)?.toDouble() ?? 0;
          final currentWaitStartedAt =
              data['currentWaitStartedAt'] as Timestamp?;

          double liveWaitSeconds = totalWaitSeconds;

          if (isWaiting && currentWaitStartedAt != null) {
            final elapsedSeconds = DateTime.now()
                .difference(currentWaitStartedAt.toDate())
                .inSeconds;

            liveWaitSeconds += elapsedSeconds < 0 ? 0 : elapsedSeconds;
          }
          final pricing = RidePricing.fromRide(data);
          final liveWaitCost = FareCalculator.calculateWaitCost(
            Duration(seconds: liveWaitSeconds.round()),
            pricing: pricing,
          );
          final liveFare = liveDistanceKm == null
              ? null
              : FareCalculator.liveFare(liveDistanceKm, pricing: pricing) +
                    liveWaitCost;
          // ===============================
          // COMPLETED / CANCELLED
          // ===============================

          if (status == 'completed' || status == 'cancelled') {
            final theme = Theme.of(context);
            final completed = status == 'completed';
            final alreadyRated = data['rating'] != null;
            final storedWaitCost = waitCost ?? 0.0;

            final ratingLabels = [
              'Selecteer een beoordeling',
              'Zeer slecht',
              'Matig',
              'Voldoende',
              'Goed',
              'Uitstekend',
            ];

            return SafeArea(
              child: Center(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Center(
                        child: Container(
                          width: 96,
                          height: 96,
                          decoration: BoxDecoration(
                            shape: BoxShape.circle,
                            color: completed
                                ? ZizzrColors.success.withValues(alpha: 0.10)
                                : ZizzrColors.danger.withValues(alpha: 0.10),
                          ),
                          child: Icon(
                            completed
                                ? Icons.check_circle_outline_rounded
                                : Icons.cancel_outlined,
                            size: 56,
                            color: completed
                                ? ZizzrColors.success
                                : ZizzrColors.danger,
                          ),
                        ),
                      ),

                      const SizedBox(height: 20),

                      Text(
                        completed ? 'Je bent aangekomen!' : 'Rit geannuleerd',
                        style: theme.textTheme.headlineMedium,
                        textAlign: TextAlign.center,
                      ),

                      const SizedBox(height: 8),

                      Text(
                        completed
                            ? 'Bedankt dat je met Zizzr hebt gereden.'
                            : 'Je kunt altijd een nieuwe Zizzr bestellen.',
                        style: theme.textTheme.bodyMedium,
                        textAlign: TextAlign.center,
                      ),

                      const SizedBox(height: 24),

                      if (completed && finalPrice != null) ...[
                        Container(
                          padding: const EdgeInsets.all(20),
                          decoration: BoxDecoration(
                            color: ZizzrColors.background,
                            borderRadius: BorderRadius.circular(24),
                            border: Border.all(color: ZizzrColors.border),
                          ),
                          child: Column(
                            children: [
                              Text(
                                'Totale ritprijs',
                                style: theme.textTheme.bodySmall,
                              ),

                              const SizedBox(height: 8),

                              Text(
                                'SRD ${finalPrice.toStringAsFixed(2)}',
                                style: theme.textTheme.headlineMedium?.copyWith(
                                  fontWeight: FontWeight.w800,
                                ),
                              ),

                              const SizedBox(height: 16),
                              const Divider(),
                              const SizedBox(height: 12),

                              if (liveDistanceKm != null) ...[
                                _receiptRow(
                                  'Gereden afstand',
                                  '${liveDistanceKm.toStringAsFixed(2)} km',
                                ),
                                const SizedBox(height: 12),
                              ],

                              _receiptRow(
                                'Ritprijs',
                                'SRD ${(finalPrice - storedWaitCost).toStringAsFixed(2)}',
                              ),

                              const SizedBox(height: 12),

                              _receiptRow(
                                'Wachtgeld',
                                'SRD ${storedWaitCost.toStringAsFixed(2)}',
                              ),
                            ],
                          ),
                        ),

                        const SizedBox(height: 28),
                      ],

                      if (completed && !alreadyRated) ...[
                        Text(
                          'Hoe was je rit?',
                          style: theme.textTheme.titleLarge,
                          textAlign: TextAlign.center,
                        ),

                        const SizedBox(height: 6),

                        Text(
                          'Beoordeel je chauffeur',
                          style: theme.textTheme.bodySmall,
                          textAlign: TextAlign.center,
                        ),

                        const SizedBox(height: 12),

                        Row(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: List.generate(5, (index) {
                            final star = index + 1;

                            return Flexible(
                              child: IconButton(
                                tooltip: '$star sterren',
                                iconSize: 36,
                                onPressed: submittingRating
                                    ? null
                                    : () {
                                        setState(() {
                                          selectedStars = star;
                                        });
                                      },
                                icon: Icon(
                                  star <= selectedStars
                                      ? Icons.star_rounded
                                      : Icons.star_border_rounded,
                                  color: star <= selectedStars
                                      ? Colors.amber
                                      : Colors.grey.shade400,
                                ),
                              ),
                            );
                          }),
                        ),

                        Text(
                          ratingLabels[selectedStars],
                          style: theme.textTheme.bodySmall,
                          textAlign: TextAlign.center,
                        ),

                        const SizedBox(height: 20),

                        TextField(
                          controller: commentController,
                          enabled: !submittingRating,
                          maxLines: 3,
                          maxLength: 500,
                          decoration: const InputDecoration(
                            hintText: 'Vertel ons over je rit (optioneel)',
                          ),
                        ),

                        const SizedBox(height: 12),

                        ElevatedButton(
                          onPressed: selectedStars == 0 || submittingRating
                              ? null
                              : () => submitRating(driverId),
                          child: submittingRating
                              ? const SizedBox(
                                  width: 22,
                                  height: 22,
                                  child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                  ),
                                )
                              : const Text('Beoordeling versturen'),
                        ),

                        const SizedBox(height: 12),
                      ],

                      if (completed && alreadyRated) ...[
                        Container(
                          padding: const EdgeInsets.all(16),
                          decoration: BoxDecoration(
                            color: ZizzrColors.success.withValues(alpha: 0.08),
                            borderRadius: BorderRadius.circular(16),
                          ),
                          child: const Row(
                            children: [
                              Icon(
                                Icons.check_circle_rounded,
                                color: ZizzrColors.success,
                              ),
                              SizedBox(width: 12),
                              Expanded(
                                child: Text('Bedankt voor je beoordeling!'),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 20),
                      ],

                      OutlinedButton(
                        onPressed: submittingRating
                            ? null
                            : () => Navigator.popUntil(
                                context,
                                (route) => route.isFirst,
                              ),
                        child: const Text('Terug naar home'),
                      ),
                    ],
                  ),
                ),
              ),
            );
          }

          // ===============================
          // WACHTEN OP GPS
          // ===============================
          if (driverLocation == null) {
            return const Center(child: Text("Wachten op chauffeur GPS..."));
          }

          // FIX: null-safety op driverLocation keys
          final lat = (driverLocation['lat'] as num?)?.toDouble();
          final lng = (driverLocation['lng'] as num?)?.toDouble();

          if (lat == null || lng == null) {
            return const Center(child: Text("Locatie chauffeur onbekend..."));
          }

          final driverPos = LatLng(lat, lng);

          final pickupPos = pickup != null
              ? LatLng(pickup.latitude, pickup.longitude)
              : null;

          final destinationPos = destination != null
              ? LatLng(destination.latitude, destination.longitude)
              : null;

          // Centreer kaart op chauffeur bij eerste update
          if (!firstMoveDone) {
            firstMoveDone = true;
            WidgetsBinding.instance.addPostFrameCallback((_) {
              mapController.move(driverPos, 15);
            });
          }

          // FIX: route wisselt op basis van status
          // - accepted/arrived → chauffeur naar pickup
          // - started         → chauffeur naar bestemming
          if (status == 'started' && destinationPos != null) {
            fetchRoute(driverPos, destinationPos);
          } else if (pickupPos != null) {
            fetchRoute(driverPos, pickupPos);
          }

          // ===============================
          // KAART
          // ===============================
          return Stack(
            children: [
              FlutterMap(
                mapController: mapController,
                options: MapOptions(initialCenter: driverPos, initialZoom: 15),
                children: [
                  TileLayer(
                    urlTemplate: ZizzrTileConfig.urlTemplate,
                    userAgentPackageName: 'com.zizzr.app',
                  ),
                  PolylineLayer(
                    polylines: [
                      if (routePoints.isNotEmpty)
                        Polyline(
                          points: routePoints,
                          strokeWidth: 5,
                          // Blauw = naar pickup, groen = naar bestemming
                          color: ZizzrColors.primary,
                        ),
                    ],
                  ),
                  MarkerLayer(
                    markers: [
                      // Chauffeur
                      Marker(
                        point: driverPos,
                        width: 80,
                        height: 80,
                        child: const Icon(Icons.local_taxi, size: 45),
                      ),
                      // Pickup
                      if (pickupPos != null)
                        Marker(
                          point: pickupPos,
                          width: 80,
                          height: 80,
                          child: const Icon(
                            Icons.person_pin_circle,
                            size: 45,
                            color: Colors.blue,
                          ),
                        ),
                      // Bestemming
                      if (destinationPos != null)
                        Marker(
                          point: destinationPos,
                          width: 80,
                          height: 80,
                          child: const Icon(
                            Icons.location_on,
                            size: 45,
                            color: Colors.red,
                          ),
                        ),
                    ],
                  ),
                  const ZizzrMapAttribution(),
                ],
              ),

              // Status banner bovenaan
              Positioned(
                top: 16,
                left: 16,
                right: 16,
                child: ZizzrRideStatus(status: status, isWaiting: isWaiting),
              ),

              // Wachttijd-stopwatch: zichtbaar bij aankomst-wacht én bij
              // een tussenstop tijdens de rit
              if (isWaiting && status != 'completed' && status != 'cancelled')
                Positioned(
                  top: 112,
                  left: 16,
                  right: 16,
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 10,
                    ),
                    decoration: BoxDecoration(
                      color: Colors.orange.shade50,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: Colors.orange),
                      boxShadow: const [
                        BoxShadow(color: Colors.black26, blurRadius: 6),
                      ],
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          children: [
                            const Icon(
                              Icons.timer_outlined,
                              size: 18,
                              color: Colors.orange,
                            ),
                            const SizedBox(width: 6),
                            Text(
                              _formatDuration(
                                Duration(seconds: liveWaitSeconds.round()),
                              ),
                              style: const TextStyle(
                                fontWeight: FontWeight.bold,
                                fontFeatures: [FontFeature.tabularFigures()],
                              ),
                            ),
                          ],
                        ),
                        Text(
                          liveWaitCost > 0
                              ? "Wachtgeld: srd ${liveWaitCost.toStringAsFixed(2)}"
                              : "Gratis wachttijd",
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            color: liveWaitCost > 0
                                ? Colors.orange.shade800
                                : Colors.black54,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),

              // Live meter tijdens de rit
              if (status == 'started' && liveDistanceKm != null)
                Positioned(
                  top: isWaiting ? 168 : 112,
                  left: 16,
                  right: 16,
                  child: Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 14,
                      vertical: 10,
                    ),
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.95),
                      borderRadius: BorderRadius.circular(12),
                      boxShadow: const [
                        BoxShadow(color: Colors.black26, blurRadius: 6),
                      ],
                    ),
                    child: Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          "${liveDistanceKm.toStringAsFixed(2)} km",
                          style: const TextStyle(fontWeight: FontWeight.bold),
                        ),
                        if (liveFare != null)
                          Text(
                            "srd ${liveFare.toStringAsFixed(2)}",
                            style: const TextStyle(
                              fontWeight: FontWeight.bold,
                              color: Colors.green,
                            ),
                          ),
                      ],
                    ),
                  ),
                ),

              // Chauffeur-info onderaan
              if (driverId != null)
                Positioned(
                  left: 16,
                  right: 16,
                  bottom: 16,
                  child: ZizzrDriverCard(
                    driver: driver,
                    averageRating: avgRating,
                    ratingCount: ratingCount,
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}
