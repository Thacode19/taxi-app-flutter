import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import '../../utils/fare_calculator.dart';
import 'driver_request_screen.dart';
import '../../services/zizzr_api_service.dart';

class DriverRideControlScreen extends StatefulWidget {
  final String rideId;
  final String driverId;

  const DriverRideControlScreen({
    super.key,
    required this.rideId,
    required this.driverId,
  });

  @override
  State<DriverRideControlScreen> createState() =>
      _DriverRideControlScreenState();
}

class _DriverRideControlScreenState extends State<DriverRideControlScreen> {
  StreamSubscription<Position>? liveGps;
  Timer? _tickTimer;
  bool isUpdating = false;
  bool isCancelling = false;
  bool isTogglingWait = false;

  // Voorkomt meerdere gelijktijdige verzoeken om een rit af te ronden.
  bool isCompletingRide = false;

  // Voorkomt overlappende GPS-verzoeken naar de Cloud Function.
  bool _isSendingGps = false;
  static const bool _useFirebaseEmulators = bool.fromEnvironment(
    'USE_FIREBASE_EMULATORS',
    defaultValue: false,
  );

  bool _isRefreshingArrivalGps = false;

  // Bijgehouden vanuit de Firestore-stream, gebruikt door de GPS-listener
  // om te beslissen of er afstand/kosten opgeteld moeten worden.
  //String _rideStatus = 'accepted';
  bool _isWaiting = false;
  // Nog geen ritstatus ontvangen vanuit Firestore.
  // GPS wordt pas naar de server verstuurd na bevestiging van de status.
  String _rideStatusForGps = 'unknown';
  // Wordt true nadat GPS is ingeschakeld en toestemming is verleend.
  bool _gpsPermissionReady = false;
  // Voorkomt dat GPS meerdere keren wordt gestopt.
  bool _isStoppingGps = false;
  // Voorkomt gelijktijdige aanvragen van de eerste GPS-positie.
  bool _isFetchingInitialGps = false;
  //Position? _lastMeterPosition;
  // Voorkomt dat de eerste GPS-opvraag bij iedere
  // Firestore-update opnieuw wordt ingepland.
  bool _initialGpsAfterStatusRequested = false;
  // Kaart: eigen live positie + route, wisselt mee per status.
  final MapController mapController = MapController();
  LatLng? myPosition;
  List<LatLng> routePoints = [];
  String? lastRouteKey;

  @override
  void initState() {
    super.initState();
    startGps();
    // Enkel voor het live bijwerken van de stopwatch-weergave (1x/sec),
    // schrijft niets naar Firestore.
    _tickTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() {});
    });
  }

  Future<bool> _sendGpsToServer(Position pos) async {
    if (!_useFirebaseEmulators && pos.isMocked) {
      debugPrint('Gesimuleerde GPS-locatie geweigerd.');
      return false;
    }
    final canSendLiveGps =
        _rideStatusForGps == 'accepted' ||
        _rideStatusForGps == 'arrived' ||
        _rideStatusForGps == 'started';

    if (!canSendLiveGps) return false;

    // Voorkom gelijktijdige GPS-verzoeken.
    if (_isSendingGps) return false;

    _isSendingGps = true;

    try {
      await ZizzrApiService.updateRideLocation(
        rideId: widget.rideId,
        latitude: pos.latitude,
        longitude: pos.longitude,
        accuracy: pos.accuracy,
      );
      debugPrint('GPS succesvol verzonden via Zizzr API');
      return true;
    } on ZizzrApiException catch (e) {
      debugPrint('GPS API error: ${e.statusCode} ${e.message}');
      return false;
    } catch (e) {
      debugPrint('GPS verzenden mislukt: $e');
      return false;
    } finally {
      _isSendingGps = false;
    }
  }

  Future<void> _sendCurrentGpsIfAvailable() async {
    if (!mounted || !_gpsPermissionReady || _isRefreshingArrivalGps) {
      return;
    }

    final canSendLiveGps =
        _rideStatusForGps == 'accepted' ||
        _rideStatusForGps == 'arrived' ||
        _rideStatusForGps == 'started';

    if (!canSendLiveGps || _isFetchingInitialGps) return;

    _isFetchingInitialGps = true;

    try {
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 15),
        ),
      );

      if (!mounted) return;

      setState(() {
        myPosition = LatLng(pos.latitude, pos.longitude);
      });
      if (_isRefreshingArrivalGps) return;
      final gpsSent = await _sendGpsToServer(pos);

      if (!gpsSent && mounted) {
        debugPrint(
          'Eerste GPS-verzending niet gelukt; nieuwe poging toegestaan.',
        );

        _initialGpsAfterStatusRequested = false;
      }
    } catch (e) {
      debugPrint('Eerste GPS-positie ophalen mislukt: $e');

      // Sta een nieuwe poging toe bij een volgende
      // Firestore-update.
      _initialGpsAfterStatusRequested = false;
    } finally {
      _isFetchingInitialGps = false;
    }
  }

  Future<void> startGps() async {
    if (liveGps != null) return;

    bool serviceEnabled = await Geolocator.isLocationServiceEnabled();
    if (!serviceEnabled) {
      _showError(
        "Locatieservice is uitgeschakeld. Schakel het in om door te gaan.",
      );
      return;
    }

    LocationPermission permission = await Geolocator.requestPermission();

    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever) {
      _showError(
        "Locatiepermissie geweigerd. De rit kan niet worden bijgehouden.",
      );
      return;
    }
    // GPS-toestemming is verleend.
    if (!mounted) return;

    _gpsPermissionReady = true;

    debugPrint('GPS-permissie gereed');

    // Firestore kan de ritstatus al hebben geladen
    // voordat de GPS-permissie beschikbaar was.
    final hasActiveRideStatus =
        _rideStatusForGps == 'accepted' ||
        _rideStatusForGps == 'arrived' ||
        _rideStatusForGps == 'started';

    if (hasActiveRideStatus) {
      _sendCurrentGpsIfAvailable();
    }
    // De eerste GPS-opvraag gebeurt zodra Firestore
    // de ritstatus heeft bevestigd.
    if (!mounted) return;

    liveGps =
        Geolocator.getPositionStream(
          locationSettings: const LocationSettings(
            accuracy: LocationAccuracy.high,
            distanceFilter: 10,
          ),
        ).listen((pos) async {
          // Werk de live locatie op de kaart bij.
          if (mounted) {
            setState(() => myPosition = LatLng(pos.latitude, pos.longitude));
          }

          // Verstuur GPS naar de beveiligde Cloud Function.
          if (!_isRefreshingArrivalGps) {
            await _sendGpsToServer(pos);
          }
        });
  }

  /// Route op de kaart: verandert mee met de fase van de rit.
  /// - accepted: van jouw positie naar het ophaalpunt
  /// - arrived:  van ophaalpunt naar bestemming (voorbeeld van de rit)
  /// - started:  van jouw (live) positie naar de bestemming
  Future<void> fetchRoute(LatLng start, LatLng end) async {
    final key =
        '${start.latitude},${start.longitude}-'
        '${end.latitude},${end.longitude}';
    if (key == lastRouteKey) return;
    lastRouteKey = key;

    try {
      final url = Uri.parse(
        'https://router.project-osrm.org/route/v1/driving/'
        '${start.longitude},${start.latitude};'
        '${end.longitude},${end.latitude}'
        '?overview=full&geometries=geojson',
      );

      final response = await http.get(url);
      if (response.statusCode == 200) {
        final data = json.decode(response.body);
        final coords =
            data['routes'][0]['geometry']['coordinates'] as List<dynamic>;
        final points = coords
            .map<LatLng>(
              (c) => LatLng((c[1] as num).toDouble(), (c[0] as num).toDouble()),
            )
            .toList();

        if (!mounted) return;
        setState(() => routePoints = points);
      }
    } catch (e) {
      debugPrint("Route error: $e");
    }
  }

  Future<void> _stopGpsSafely() async {
    if (_isStoppingGps || liveGps == null) return;

    _isStoppingGps = true;

    try {
      final subscription = liveGps;
      liveGps = null;

      await subscription?.cancel();

      debugPrint('GPS-tracking gestopt na beëindiging rit.');
    } catch (e) {
      debugPrint('GPS stoppen mislukt: $e');
    } finally {
      _isStoppingGps = false;
    }
  }

  void _goToDashboard() {
    Navigator.pushAndRemoveUntil(
      context,
      MaterialPageRoute(
        builder: (_) => DriverRequestScreen(driverId: widget.driverId),
      ),
      (route) => false,
    );
  }

  // Alle wachtmutaties gebeuren via de Cloud Function.
  // Let op: de backend accepteert alleen ritten met status 'started'.
  Future<void> setStatus(String status) async {
    if (isUpdating || isTogglingWait || isCancelling || isCompletingRide) {
      return;
    }
    setState(() => isUpdating = true);

    try {
      final String action;

      switch (status) {
        case 'arrived':
          await _refreshGpsBeforeArrival();

          if (!mounted) return;

          action = 'arrive';
          break;
        case 'started':
          action = 'start';
          break;

        default:
          throw StateError('Ongeldige statusovergang.');
      }

      final result = await ZizzrApiService.updateRideStatus(
        rideId: widget.rideId,
        action: action,
      );

      debugPrint('Zizzr status succesvol gewijzigd: $result');

      if (!mounted) return;

      setState(() {
        lastRouteKey = null;
        routePoints = [];
      });
    } on ZizzrApiException catch (e) {
      debugPrint('Status API error: ${e.statusCode} ${e.message}');

      if (mounted) {
        _showError(e.message);
      }
    } catch (e) {
      debugPrint('Status error: $e');

      if (mounted) {
        _showError('Ritstatus wijzigen mislukt.');
      }
    } finally {
      if (mounted) {
        setState(() => isUpdating = false);
      }
    }
  }

  Future<void> _refreshGpsBeforeArrival() async {
    _isRefreshingArrivalGps = true;

    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        throw ZizzrApiException(409, 'Schakel je GPS in om te arriveren.');
      }

      final permission = await Geolocator.checkPermission();

      if (permission != LocationPermission.always &&
          permission != LocationPermission.whileInUse) {
        throw ZizzrApiException(409, 'Geef eerst toestemming voor je locatie.');
      }

      // Wacht totdat een eventueel lopend GPS-verzoek klaar is.
      final deadline = DateTime.now().add(const Duration(seconds: 25));

      while (_isSendingGps) {
        if (!mounted || DateTime.now().isAfter(deadline)) {
          throw ZizzrApiException(
            409,
            'GPS wordt nog bijgewerkt. Probeer opnieuw.',
          );
        }

        await Future<void>.delayed(const Duration(milliseconds: 100));
      }

      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 15),
        ),
      );

      if (!mounted) {
        throw StateError('Ritscherm gesloten.');
      }

      if (!_useFirebaseEmulators && position.isMocked) {
        throw ZizzrApiException(
          409,
          'Gesimuleerde GPS-locaties zijn niet toegestaan.',
        );
      }

      final age = DateTime.now().difference(position.timestamp);

      if (age.isNegative || age > const Duration(seconds: 15)) {
        throw ZizzrApiException(409, 'Geen actuele GPS-meting beschikbaar.');
      }

      if (!position.accuracy.isFinite ||
          position.accuracy < 0 ||
          position.accuracy > 30) {
        throw ZizzrApiException(
          409,
          'GPS is onvoldoende nauwkeurig. Probeer opnieuw.',
        );
      }

      setState(() {
        myPosition = LatLng(position.latitude, position.longitude);
      });

      final sent = await _sendGpsToServer(position);

      if (!sent) {
        throw ZizzrApiException(
          409,
          'GPS-locatie kon niet worden bevestigd. Probeer opnieuw.',
        );
      }
    } finally {
      _isRefreshingArrivalGps = false;
    }
  }

  Future<void> completeRide() async {
    if (isCompletingRide || isUpdating || isTogglingWait) return;

    setState(() => isCompletingRide = true);

    try {
      final result = await ZizzrApiService.completeRide(rideId: widget.rideId);

      debugPrint('Rit succesvol afgerond: $result');

      // Firestore levert automatisch de nieuwe ritstatus
      // en definitieve prijs aan de bestaande StreamBuilder.
      // We schrijven hier niets rechtstreeks naar Firestore.
    } on ZizzrApiException catch (e) {
      debugPrint('CompleteRide error: ${e.statusCode} ${e.message}');

      if (mounted) {
        _showError(e.message);
      }
    } catch (e) {
      debugPrint('CompleteRide onverwachte fout: $e');

      if (mounted) {
        _showError('Rit afronden mislukt. Probeer opnieuw.');
      }
    } finally {
      if (mounted) {
        setState(() => isCompletingRide = false);
      }
    }
  }

  /// Start of stop een tussenstop via de beveiligde serverfunctie.
  Future<void> toggleMidRideWait() async {
    if (isTogglingWait || isUpdating) return;
    setState(() => isTogglingWait = true);

    try {
      final rideRef = FirebaseFirestore.instance
          .collection('rides')
          .doc(widget.rideId);
      final rideSnap = await rideRef.get();
      if (!rideSnap.exists) throw StateError('Rit niet gevonden.');
      final rideData = rideSnap.data() ?? <String, dynamic>{};
      if (rideData['status'] != 'started') {
        throw StateError('De rit is nog niet gestart.');
      }

      final currentlyWaiting = rideData['isWaiting'] == true;
      final action = currentlyWaiting ? 'stop' : 'start';
      await ZizzrApiService.toggleRideWait(
        rideId: widget.rideId,
        action: action,
      );

      // De Firestore-stream levert de gezaghebbende nieuwe toestand.
      // Wis het GPS-basisstation om afstandssprongen te vermijden.
      //_lastMeterPosition = null;
    } on ZizzrApiException catch (e) {
      debugPrint('Wait function error: ${e.statusCode} ${e.message}');
      _showError(e.message);
    } catch (e) {
      debugPrint('Wait toggle error: $e');
      _showError('Wachtklok wijzigen mislukt. Probeer opnieuw.');
    } finally {
      if (mounted) setState(() => isTogglingWait = false);
    }
  }

  Future<void> cancelRide({bool noShow = false}) async {
    if (isCancelling || isUpdating || isCompletingRide || isTogglingWait) {
      return;
    }

    setState(() => isCancelling = true);

    try {
      final confirm = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(noShow ? 'Passagier niet verschenen?' : 'Rit annuleren?'),
          content: Text(
            noShow
                ? 'Bevestig dat de passagier na 10 minuten niet is verschenen.'
                : 'Weet je zeker dat je de rit wilt annuleren?',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Nee'),
            ),
            TextButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text(
                'Bevestigen',
                style: TextStyle(color: Colors.red),
              ),
            ),
          ],
        ),
      );

      if (confirm != true || !mounted) return;

      final result = await ZizzrApiService.cancelRide(
        rideId: widget.rideId,
        reason: noShow ? 'passenger_no_show' : 'driver_cancelled',
      );

      debugPrint('Rit succesvol geannuleerd: $result');

      await _stopGpsSafely();

      if (!mounted) return;

      _goToDashboard();
    } on ZizzrApiException catch (e) {
      debugPrint('Cancel API error: ${e.statusCode} ${e.message}');

      if (mounted) {
        _showError(e.message);
      }
    } catch (e) {
      debugPrint('Cancel error: $e');

      if (mounted) {
        _showError('Annuleren mislukt. Probeer opnieuw.');
      }
    } finally {
      if (mounted) {
        setState(() => isCancelling = false);
      }
    }
  }

  void _showError(String message) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(message),
        backgroundColor: Colors.red.shade700,
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  @override
  void dispose() {
    liveGps?.cancel();
    _tickTimer?.cancel();
    super.dispose();
  }

  Widget _actionButton(String text, String status, Color color) {
    return SizedBox(
      width: double.infinity,
      height: 55,
      child: ElevatedButton(
        style: ElevatedButton.styleFrom(backgroundColor: color),
        onPressed: isUpdating ? null : () => setStatus(status),
        child: isUpdating
            ? const CircularProgressIndicator(color: Colors.white)
            : Text(
                text,
                style: const TextStyle(fontSize: 18, color: Colors.white),
              ),
      ),
    );
  }

  String _statusLabel(String status) {
    switch (status) {
      case 'accepted':
        return 'Geaccepteerd';
      case 'arrived':
        return 'Gearriveerd';
      case 'started':
        return 'Onderweg';
      case 'completed':
        return 'Voltooid';
      case 'cancelled':
        return 'Geannuleerd';
      default:
        return status;
    }
  }

  String _formatDuration(Duration d) {
    final minutes = d.inMinutes.remainder(60).toString().padLeft(2, '0');
    final seconds = d.inSeconds.remainder(60).toString().padLeft(2, '0');
    return "$minutes:$seconds";
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      child: Scaffold(
        appBar: AppBar(
          title: const Text("Rit Beheren"),
          automaticallyImplyLeading: false,
        ),
        body: StreamBuilder<DocumentSnapshot>(
          stream: FirebaseFirestore.instance
              .collection('rides')
              .doc(widget.rideId)
              .snapshots(),
          builder: (context, snapshot) {
            if (snapshot.connectionState == ConnectionState.waiting) {
              //return const Center(child: CircularProgressIndicator());
            }

            if (!snapshot.hasData || !snapshot.data!.exists) {
              return const Center(child: Text("Rit niet gevonden"));
            }

            final data = snapshot.data!.data() as Map<String, dynamic>? ?? {};
            final status = data['status'] as String? ?? 'unknown';
            // Houd de GPS-status gelijk aan de ritstatus in Firestore.
            _rideStatusForGps = status;
            // Vraag een GPS-positie op zodra Firestore de ritstatus bevestigt.
            // Voer dit maximaal één keer uit.
            if (!_initialGpsAfterStatusRequested &&
                (status == 'accepted' ||
                    status == 'arrived' ||
                    status == 'started')) {
              _initialGpsAfterStatusRequested = true;

              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (!mounted) return;
                _sendCurrentGpsIfAvailable();
              });
            }
            final bool isFinished =
                status == 'completed' || status == 'cancelled';
            // Stop GPS zodra Firestore bevestigt dat de rit is beëindigd.
            if (isFinished && liveGps != null && !_isStoppingGps) {
              WidgetsBinding.instance.addPostFrameCallback((_) {
                if (!mounted) return;

                // Controleer opnieuw voordat de stopactie begint.
                if (_rideStatusForGps == 'completed' ||
                    _rideStatusForGps == 'cancelled') {
                  _stopGpsSafely();
                }
              });
            }

            //_rideStatus = status;
            //String _rideStatusForGps = 'accepted';
            _isWaiting = data['isWaiting'] == true;

            final liveDistanceKm =
                (data['liveDistanceKm'] as num?)?.toDouble() ?? 0.0;
            //final liveFare = FareCalculator.liveFare(liveDistanceKm);
            final finalPrice = (data['finalPrice'] as num?)?.toDouble();
            final storedWaitCost = (data['waitCost'] as num?)?.toDouble() ?? 0;
            final totalWaitSeconds =
                (data['totalWaitSeconds'] as num?)?.toDouble() ?? 0;
            final currentWaitStartedAt =
                data['currentWaitStartedAt'] as Timestamp?;

            // Live stopwatch: totale wachttijd tot nu toe (al afgesloten
            // periodes + eventuele lopende periode).
            double liveWaitSeconds = totalWaitSeconds;
            if (_isWaiting && currentWaitStartedAt != null) {
              liveWaitSeconds += DateTime.now()
                  .difference(currentWaitStartedAt.toDate())
                  .inSeconds;
            }
            final liveWaitCost = FareCalculator.calculateWaitCost(
              Duration(seconds: liveWaitSeconds.round()),
            );
            final liveFare =
                FareCalculator.liveFare(liveDistanceKm) + liveWaitCost;

            final canCancel = status == 'accepted' || status == 'arrived';

            final canMarkNoShow =
                status == 'arrived' &&
                _isWaiting &&
                currentWaitStartedAt != null &&
                DateTime.now()
                        .difference(currentWaitStartedAt.toDate())
                        .inSeconds >=
                    600;
            // ===============================
            // KAART-DATA: pickup/bestemming + route per fase
            // ===============================
            final pickup = data['pickup'] as GeoPoint?;
            final destination = data['destination'] as GeoPoint?;
            final pickupPos = pickup != null
                ? LatLng(pickup.latitude, pickup.longitude)
                : null;
            final destinationPos = destination != null
                ? LatLng(destination.latitude, destination.longitude)
                : null;

            if (!isFinished) {
              if (status == 'accepted' &&
                  myPosition != null &&
                  pickupPos != null) {
                fetchRoute(myPosition!, pickupPos);
              } else if (status == 'arrived' &&
                  pickupPos != null &&
                  destinationPos != null) {
                fetchRoute(pickupPos, destinationPos);
              } else if (status == 'started' &&
                  myPosition != null &&
                  destinationPos != null) {
                fetchRoute(myPosition!, destinationPos);
              }
            }

            Widget? actionBtn;
            if (status == 'accepted') {
              actionBtn = _actionButton(
                "Ik ben gearriveerd",
                "arrived",
                Colors.blue,
              );
            } else if (status == 'arrived') {
              actionBtn = _actionButton("Start Rit", "started", Colors.green);
            } else if (status == 'started' && !_isWaiting) {
              actionBtn = SizedBox(
                width: double.infinity,
                height: 55,
                child: ElevatedButton(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: Colors.green,
                  ),
                  onPressed: (isCompletingRide || isUpdating || isTogglingWait)
                      ? null
                      : completeRide,
                  child: isCompletingRide
                      ? const CircularProgressIndicator(color: Colors.white)
                      : const Text(
                          'Rit afronden',
                          style: TextStyle(fontSize: 18, color: Colors.white),
                        ),
                ),
              );
            }

            return Column(
              children: [
                if (!isFinished)
                  SizedBox(
                    height: 240,
                    child: FlutterMap(
                      mapController: mapController,
                      options: MapOptions(
                        initialCenter:
                            myPosition ??
                            pickupPos ??
                            destinationPos ??
                            const LatLng(5.852, -55.203), // Paramaribo fallback
                        initialZoom: 14,
                      ),
                      children: [
                        TileLayer(
                          urlTemplate:
                              'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                          userAgentPackageName: 'com.zizzr.app',
                        ),
                        if (routePoints.isNotEmpty)
                          PolylineLayer(
                            polylines: [
                              Polyline(
                                points: routePoints,
                                strokeWidth: 4,
                                color: status == 'started'
                                    ? Colors.green
                                    : Colors.blue,
                              ),
                            ],
                          ),
                        MarkerLayer(
                          markers: [
                            if (myPosition != null)
                              Marker(
                                point: myPosition!,
                                width: 50,
                                height: 50,
                                child: const Icon(
                                  Icons.local_taxi,
                                  color: Colors.black,
                                  size: 34,
                                ),
                              ),
                            // Ophaalpunt: tonen zolang je er nog niet
                            // voorbij bent (accepted/arrived).
                            if (pickupPos != null &&
                                (status == 'accepted' || status == 'arrived'))
                              Marker(
                                point: pickupPos,
                                width: 55,
                                height: 55,
                                child: const Icon(
                                  Icons.person_pin_circle,
                                  color: Colors.blue,
                                  size: 38,
                                ),
                              ),
                            // Bestemming: relevant vanaf 'arrived' (voorbeeld
                            // van de rit) en tijdens 'started' (live).
                            if (destinationPos != null &&
                                (status == 'arrived' || status == 'started'))
                              Marker(
                                point: destinationPos,
                                width: 55,
                                height: 55,
                                child: const Icon(
                                  Icons.location_on,
                                  color: Colors.red,
                                  size: 38,
                                ),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
                Expanded(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        if (isFinished) ...[
                          const Icon(Icons.local_taxi, size: 90),
                          const SizedBox(height: 20),
                        ],

                        Text(
                          "Status: ${_statusLabel(status)}",
                          style: const TextStyle(
                            fontSize: 26,
                            fontWeight: FontWeight.bold,
                          ),
                        ),

                        if (status == 'unknown')
                          const Padding(
                            padding: EdgeInsets.only(top: 10),
                            child: Text(
                              "Onbekende ritstatus. Neem contact op met support.",
                              textAlign: TextAlign.center,
                              style: TextStyle(color: Colors.orange),
                            ),
                          ),

                        // Live stopwatch, zichtbaar tijdens elke wachtperiode
                        // (aankomst-wacht óf een tussenstop tijdens de rit).
                        if (_isWaiting && status == 'started') ...[
                          const SizedBox(height: 20),
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(16),
                            decoration: BoxDecoration(
                              color: Colors.orange.shade50,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: Colors.orange),
                            ),
                            child: Column(
                              children: [
                                const Text(
                                  "Wachttijd",
                                  style: TextStyle(color: Colors.black54),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  _formatDuration(
                                    Duration(seconds: liveWaitSeconds.round()),
                                  ),
                                  style: const TextStyle(
                                    fontSize: 32,
                                    fontWeight: FontWeight.bold,
                                    fontFeatures: [
                                      FontFeature.tabularFigures(),
                                    ],
                                  ),
                                ),
                                Text(
                                  liveWaitCost > 0
                                      ? "Wachtgeld: srd ${liveWaitCost.toStringAsFixed(2)}"
                                      : "Nog binnen gratis ${FareCalculator.freeWaitMinutes} min",
                                  style: TextStyle(
                                    color: liveWaitCost > 0
                                        ? Colors.orange.shade800
                                        : Colors.black54,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],

                        // Live kilometerteller, zichtbaar zodra de rit gestart is
                        if (status == 'started') ...[
                          const SizedBox(height: 20),
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(16),
                            decoration: BoxDecoration(
                              color: _isWaiting
                                  ? Colors.grey.shade200
                                  : Colors.green.shade50,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(
                                color: _isWaiting ? Colors.grey : Colors.green,
                              ),
                            ),
                            child: Column(
                              children: [
                                Text(
                                  _isWaiting
                                      ? "Live meter (gepauzeerd)"
                                      : "Live meter",
                                  style: const TextStyle(color: Colors.black54),
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  "${liveDistanceKm.toStringAsFixed(2)} km",
                                  style: const TextStyle(
                                    fontSize: 30,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                Text(
                                  "srd ${liveFare.toStringAsFixed(2)}",
                                  style: TextStyle(
                                    fontSize: 20,
                                    color: _isWaiting
                                        ? Colors.black45
                                        : Colors.green,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],

                        if (isFinished && finalPrice != null) ...[
                          const SizedBox(height: 16),
                          Text(
                            "Totaal: srd ${finalPrice.toStringAsFixed(2)}",
                            style: const TextStyle(
                              fontSize: 20,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          if (storedWaitCost > 0)
                            Text(
                              "(waarvan srd ${storedWaitCost.toStringAsFixed(2)} wachtgeld)",
                              style: const TextStyle(color: Colors.black54),
                            ),
                        ],

                        const SizedBox(height: 30),
                        if (status == 'arrived' && _isWaiting) ...[
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(16),
                            decoration: BoxDecoration(
                              color: Colors.orange.shade50,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(color: Colors.orange.shade200),
                            ),
                            child: Column(
                              children: [
                                const Icon(
                                  Icons.timer_outlined,
                                  color: Colors.orange,
                                  size: 32,
                                ),
                                const SizedBox(height: 8),
                                const Text(
                                  'Wachten op passagier',
                                  style: TextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                const SizedBox(height: 8),
                                Text(
                                  '${(liveWaitSeconds ~/ 60).toString().padLeft(2, '0')}:'
                                  '${(liveWaitSeconds.toInt() % 60).toString().padLeft(2, '0')}',
                                  style: const TextStyle(
                                    fontSize: 36,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                const SizedBox(height: 8),
                                Text(
                                  liveWaitSeconds < 120
                                      ? 'Gratis wachttijd'
                                      : 'Betaalde wachttijd',
                                  style: TextStyle(
                                    color: liveWaitSeconds < 120
                                        ? Colors.green.shade700
                                        : Colors.orange.shade800,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                                const SizedBox(height: 8),
                                Text(
                                  'Wachtgeld: SRD ${liveWaitCost.toStringAsFixed(2)}',
                                  style: const TextStyle(
                                    fontSize: 20,
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(height: 16),
                        ],
                        ?actionBtn,

                        // Wachten/hervatten-knop — alleen tijdens een lopende rit
                        if (status == 'started') ...[
                          const SizedBox(height: 12),
                          SizedBox(
                            width: double.infinity,
                            height: 50,
                            child: OutlinedButton.icon(
                              style: OutlinedButton.styleFrom(
                                foregroundColor: Colors.orange.shade800,
                                side: BorderSide(color: Colors.orange.shade800),
                              ),
                              onPressed: isTogglingWait
                                  ? null
                                  : toggleMidRideWait,
                              icon: Icon(
                                _isWaiting ? Icons.play_arrow : Icons.pause,
                              ),
                              label: Text(
                                _isWaiting
                                    ? "Doorgaan (tussenstop klaar)"
                                    : "Wachten (tussenstop passagier)",
                              ),
                            ),
                          ),
                        ],

                        if (isFinished) ...[
                          const SizedBox(height: 20),
                          SizedBox(
                            width: double.infinity,
                            height: 55,
                            child: ElevatedButton.icon(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: Colors.indigo,
                              ),
                              onPressed: _goToDashboard,
                              icon: const Icon(
                                Icons.dashboard,
                                color: Colors.white,
                              ),
                              label: const Text(
                                "Terug naar Dashboard",
                                style: TextStyle(
                                  fontSize: 18,
                                  color: Colors.white,
                                ),
                              ),
                            ),
                          ),
                        ],
                        if (status == 'arrived' && _isWaiting) ...[
                          const SizedBox(height: 16),

                          if (!canMarkNoShow)
                            const Text(
                              'No-show beschikbaar na 10 minuten wachten.',
                              textAlign: TextAlign.center,
                              style: TextStyle(color: Colors.black54),
                            ),

                          if (canMarkNoShow)
                            SizedBox(
                              width: double.infinity,
                              height: 55,
                              child: OutlinedButton.icon(
                                onPressed: isCancelling || isUpdating
                                    ? null
                                    : () => cancelRide(noShow: true),
                                icon: const Icon(Icons.person_off_outlined),
                                label: const Text('Passagier niet verschenen'),
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: Colors.red.shade700,
                                ),
                              ),
                            ),
                        ],
                        if (canCancel) ...[
                          const SizedBox(height: 20),
                          SizedBox(
                            width: double.infinity,
                            height: 55,
                            child: ElevatedButton(
                              style: ElevatedButton.styleFrom(
                                backgroundColor: Colors.red,
                              ),

                              onPressed:
                                  isCancelling ||
                                      isUpdating ||
                                      isCompletingRide ||
                                      isTogglingWait
                                  ? null
                                  : cancelRide,
                              child: isCancelling
                                  ? const CircularProgressIndicator(
                                      color: Colors.white,
                                    )
                                  : const Text(
                                      "Annuleer Rit",
                                      style: TextStyle(
                                        fontSize: 18,
                                        color: Colors.white,
                                      ),
                                    ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}
