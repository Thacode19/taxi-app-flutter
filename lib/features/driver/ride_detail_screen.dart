import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'driver_ride_control.dart';
import '../../services/zizzr_api_service.dart';
import '../../core/theme/zizzr_theme.dart';
import '../../core/widgets/zizzr_wordmark.dart';

class RideDetailScreen extends StatefulWidget {
  final String rideId;
  final String driverId;

  const RideDetailScreen({
    super.key,
    required this.rideId,
    required this.driverId,
  });

  @override
  State<RideDetailScreen> createState() => _RideDetailScreenState();
}

class _RideDetailScreenState extends State<RideDetailScreen> {
  final MapController mapController = MapController();
  final Map<String, String> _addressCache = {};

  bool isAccepting = false;
  late final Stream<DocumentSnapshot<Map<String, dynamic>>> _rideStream;

  LatLng? driverLocation;
  List<LatLng> driverToPickupRoute = [];
  double? driverToPickupKm;
  String? lastDriverRouteKey;

  @override
  void initState() {
    super.initState();
    _rideStream = FirebaseFirestore.instance
        .collection('rides')
        .doc(widget.rideId)
        .snapshots();
    _loadDriverLocation();
  }

  Future<void> _loadDriverLocation() async {
    try {
      bool serviceEnabled = await Geolocator.isLocationServiceEnabled();
      if (!serviceEnabled) return;

      LocationPermission permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        return;
      }

      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
        ),
      );

      if (!mounted) return;
      setState(() {
        driverLocation = LatLng(position.latitude, position.longitude);
      });
    } catch (e) {
      debugPrint("Driver location error: $e");
    }
  }

  /// Enige route die we tonen: van de chauffeur naar het ophaalpunt.
  Future<void> fetchDriverToPickupRoute(LatLng driver, LatLng pickup) async {
    final key =
        '${driver.latitude},${driver.longitude}-'
        '${pickup.latitude},${pickup.longitude}';
    if (key == lastDriverRouteKey) return;
    lastDriverRouteKey = key;

    try {
      final url = Uri.parse(
        'https://router.project-osrm.org/route/v1/driving/'
        '${driver.longitude},${driver.latitude};'
        '${pickup.longitude},${pickup.latitude}'
        '?overview=full&geometries=geojson',
      );

      final response = await http.get(url).timeout(const Duration(seconds: 10));
      if (response.statusCode == 200) {
        final data = json.decode(response.body);
        final coords =
            data['routes'][0]['geometry']['coordinates'] as List<dynamic>;
        final points = coords
            .map<LatLng>(
              (c) => LatLng((c[1] as num).toDouble(), (c[0] as num).toDouble()),
            )
            .toList();
        final distanceMeters = (data['routes'][0]['distance'] as num)
            .toDouble();

        if (!mounted) return;
        setState(() {
          driverToPickupRoute = points;
          driverToPickupKm = distanceMeters / 1000;
        });

        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (!mounted || isAccepting) return;
          final bounds = LatLngBounds.fromPoints([driver, pickup]);
          mapController.fitCamera(
            CameraFit.bounds(
              bounds: bounds,
              padding: const EdgeInsets.all(50),
              maxZoom: 17,
            ),
          );
        });
      }
    } catch (e) {
      debugPrint("Driver route error: $e");
    }
  }

  Future<String> getAddress(double lat, double lng) async {
    final key = '$lat,$lng';
    if (_addressCache.containsKey(key)) return _addressCache[key]!;

    try {
      final url = Uri.https('nominatim.openstreetmap.org', '/reverse', {
        'lat': '$lat',
        'lon': '$lng',
        'format': 'json',
      });

      final response = await http.get(
        url,
        headers: {'User-Agent': 'flutter_app'},
      );

      if (response.statusCode == 200) {
        final data = json.decode(response.body);
        final address = data['address'];
        String readable = '';

        if (address != null) {
          final road =
              address['road'] ??
              address['pedestrian'] ??
              address['suburb'] ??
              '';
          final house = address['house_number'] ?? '';
          readable = house.isNotEmpty ? '$road $house' : road;
        }

        if (readable.isEmpty) {
          readable = data['display_name'] ?? 'Onbekend adres';
          if (readable.length > 60) {
            readable = '${readable.substring(0, 60)}...';
          }
        }

        _addressCache[key] = readable;
        return readable;
      }
    } catch (e) {
      debugPrint('Reverse geocode error: $e');
    }

    return '${lat.toStringAsFixed(4)}, ${lng.toStringAsFixed(4)}';
  }

  Future<void> acceptRide(BuildContext context, String rideId) async {
    if (isAccepting) return;

    setState(() => isAccepting = true);

    try {
      await ZizzrApiService.acceptRide(rideId: rideId);

      if (!mounted || !context.mounted) return;

      Navigator.pushReplacement(
        context,
        MaterialPageRoute(
          builder: (_) => DriverRideControlScreen(
            rideId: rideId,
            driverId: widget.driverId,
          ),
        ),
      );
    } on ZizzrApiException catch (e) {
      if (!mounted || !context.mounted) return;

      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(e.message)));
    } catch (e) {
      debugPrint('Accept ride error: $e');

      if (!mounted || !context.mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Rit accepteren mislukt. Probeer opnieuw.'),
        ),
      );
    } finally {
      if (mounted) {
        setState(() => isAccepting = false);
      }
    }
  }

  Widget _distanceCard({
    required String label,
    required String value,
    required IconData icon,
  }) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: ZizzrColors.background,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: ZizzrColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: ZizzrColors.success, size: 22),
          const SizedBox(height: 10),
          Text(label, style: Theme.of(context).textTheme.bodySmall),
          const SizedBox(height: 5),
          Text(value, style: Theme.of(context).textTheme.titleMedium),
        ],
      ),
    );
  }

  Widget _addressRow({
    required String label,
    required LatLng? location,
    required IconData icon,
    required Color color,
  }) {
    return Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Container(
          width: 42,
          height: 42,
          decoration: BoxDecoration(
            color: color.withValues(alpha: 0.10),
            borderRadius: BorderRadius.circular(12),
          ),
          child: Icon(icon, color: color, size: 22),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: Theme.of(context).textTheme.bodySmall),
              const SizedBox(height: 5),
              if (location == null)
                const Text('Adres onbekend')
              else
                FutureBuilder<String>(
                  future: getAddress(location.latitude, location.longitude),
                  builder: (context, snapshot) {
                    return Text(
                      snapshot.data ?? 'Adres laden...',
                      style: Theme.of(context).textTheme.titleMedium,
                    );
                  },
                ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _unavailableRide() {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          children: [
            Container(
              width: 88,
              height: 88,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: ZizzrColors.warning.withValues(alpha: 0.10),
              ),
              child: const Icon(
                Icons.info_outline_rounded,
                size: 46,
                color: ZizzrColors.warning,
              ),
            ),
            const SizedBox(height: 20),
            Text(
              'Rit niet meer beschikbaar',
              style: Theme.of(context).textTheme.titleLarge,
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 10),
            const Text(
              'De rit is mogelijk door een andere chauffeur '
              'geaccepteerd of door de passagier geannuleerd.',
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 24),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Terug naar dashboard'),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        title: const ZizzrWordmark(),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 16),
            child: Center(
              child: Text('Ritaanvraag', style: theme.textTheme.bodySmall),
            ),
          ),
        ],
      ),
      body: SafeArea(
        top: false,
        child: StreamBuilder<DocumentSnapshot>(
          stream: _rideStream,
          builder: (context, snapshot) {
            if (isAccepting) {
              return const Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    CircularProgressIndicator(),
                    SizedBox(height: 16),
                    Text('Rit wordt geaccepteerd...'),
                  ],
                ),
              );
            }

            if (snapshot.hasError) {
              return Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(
                        Icons.info_outline_rounded,
                        size: 48,
                        color: ZizzrColors.warning,
                      ),
                      const SizedBox(height: 16),
                      const Text(
                        'De ritgegevens kunnen momenteel '
                        'niet worden opgehaald.',
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 20),
                      ElevatedButton(
                        onPressed: () => Navigator.pop(context),
                        child: const Text('Terug naar dashboard'),
                      ),
                    ],
                  ),
                ),
              );
            }

            if (!snapshot.hasData) {
              return const Center(child: CircularProgressIndicator());
            }

            if (!snapshot.data!.exists) {
              return _unavailableRide();
            }

            final data = snapshot.data!.data() as Map<String, dynamic>;

            final status = data['status'] as String? ?? '';

            if (status != 'searching') {
              return _unavailableRide();
            }

            final pickup = data['pickup'] as GeoPoint?;
            final destination = data['destination'] as GeoPoint?;

            final distanceKm = (data['distanceKm'] as num?)?.toDouble();

            final price = (data['price'] as num?)?.toDouble();

            final pickupLatLng = pickup == null
                ? null
                : LatLng(pickup.latitude, pickup.longitude);

            final destLatLng = destination == null
                ? null
                : LatLng(destination.latitude, destination.longitude);

            if (driverLocation != null && pickupLatLng != null) {
              fetchDriverToPickupRoute(driverLocation!, pickupLatLng);
            }

            return Column(
              children: [
                Expanded(
                  child: SingleChildScrollView(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        SizedBox(
                          height: 280,
                          child: pickupLatLng == null
                              ? const Center(
                                  child: Text('Ophaallocatie onbekend'),
                                )
                              : FlutterMap(
                                  mapController: mapController,
                                  options: MapOptions(
                                    initialCenter: pickupLatLng,
                                    initialZoom: 14,
                                    minZoom: 3,
                                    maxZoom: 19,
                                  ),
                                  children: [
                                    TileLayer(
                                      urlTemplate:
                                          'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                                      userAgentPackageName: 'com.zizzr.app',
                                      maxNativeZoom: 19,
                                      errorTileCallback:
                                          (tile, error, stackTrace) {
                                            debugPrint(
                                              'ZIZZR TILE ERROR: $error',
                                            );
                                          },
                                    ),

                                    if (driverToPickupRoute.isNotEmpty)
                                      PolylineLayer(
                                        polylines: [
                                          Polyline(
                                            points: driverToPickupRoute,
                                            strokeWidth: 5,
                                            color: ZizzrColors.primary,
                                          ),
                                        ],
                                      ),

                                    MarkerLayer(
                                      markers: [
                                        if (driverLocation != null)
                                          Marker(
                                            point: driverLocation!,
                                            width: 44,
                                            height: 44,
                                            child: Container(
                                              decoration: const BoxDecoration(
                                                shape: BoxShape.circle,
                                                color: ZizzrColors.primary,
                                              ),
                                              child: const Icon(
                                                Icons.local_taxi_rounded,
                                                color: Colors.white,
                                                size: 25,
                                              ),
                                            ),
                                          ),

                                        Marker(
                                          point: pickupLatLng,
                                          width: 44,
                                          height: 44,
                                          child: Container(
                                            decoration: const BoxDecoration(
                                              shape: BoxShape.circle,
                                              color: ZizzrColors.success,
                                            ),
                                            child: const Icon(
                                              Icons.person_pin_circle,
                                              color: Colors.white,
                                              size: 28,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),

                                    RichAttributionWidget(
                                      attributions: [
                                        TextSourceAttribution(
                                          'OpenStreetMap contributors',
                                        ),
                                      ],
                                    ),
                                  ],
                                ),
                        ),

                        Padding(
                          padding: const EdgeInsets.all(20),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.stretch,
                            children: [
                              Row(
                                children: [
                                  Container(
                                    width: 52,
                                    height: 52,
                                    decoration: BoxDecoration(
                                      color: ZizzrColors.success.withValues(
                                        alpha: 0.10,
                                      ),
                                      borderRadius: BorderRadius.circular(16),
                                    ),
                                    child: const Icon(
                                      Icons.local_taxi_rounded,
                                      color: ZizzrColors.primary,
                                      size: 28,
                                    ),
                                  ),
                                  const SizedBox(width: 14),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          'Zizzr Standard',
                                          style: theme.textTheme.titleLarge,
                                        ),
                                        const SizedBox(height: 4),
                                        Text(
                                          'Nieuwe ritaanvraag',
                                          style: theme.textTheme.bodySmall,
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),

                              const SizedBox(height: 20),

                              Container(
                                padding: const EdgeInsets.all(20),
                                decoration: BoxDecoration(
                                  color: ZizzrColors.primary,
                                  borderRadius: BorderRadius.circular(22),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Text(
                                      'Geschatte ritprijs',
                                      style: TextStyle(color: Colors.white70),
                                    ),
                                    const SizedBox(height: 8),
                                    Text(
                                      price == null
                                          ? 'Onbekend'
                                          : 'SRD ${price.toStringAsFixed(2)}',
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontSize: 30,
                                        fontWeight: FontWeight.w800,
                                      ),
                                    ),
                                    const SizedBox(height: 8),
                                    const Text(
                                      'Exclusief eventuele wachttijd',
                                      style: TextStyle(
                                        color: Colors.white70,
                                        fontSize: 12,
                                      ),
                                    ),
                                  ],
                                ),
                              ),

                              const SizedBox(height: 16),

                              Row(
                                children: [
                                  Expanded(
                                    child: _distanceCard(
                                      label: 'Tot passagier',
                                      value: driverToPickupKm != null
                                          ? '${driverToPickupKm!.toStringAsFixed(2)} km'
                                          : 'Onbekend',
                                      icon: Icons.navigation_outlined,
                                    ),
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: _distanceCard(
                                      label: 'Ritafstand',
                                      value: distanceKm == null
                                          ? 'Onbekend'
                                          : '${distanceKm.toStringAsFixed(2)} km',
                                      icon: Icons.route_rounded,
                                    ),
                                  ),
                                ],
                              ),

                              const SizedBox(height: 24),

                              Text(
                                'Ritgegevens',
                                style: theme.textTheme.titleLarge,
                              ),

                              const SizedBox(height: 16),

                              _addressRow(
                                label: 'Ophalen bij',
                                location: pickupLatLng,
                                icon: Icons.person_pin_circle,
                                color: ZizzrColors.success,
                              ),

                              const Padding(
                                padding: EdgeInsets.symmetric(vertical: 14),
                                child: Divider(),
                              ),

                              _addressRow(
                                label: 'Bestemming',
                                location: destLatLng,
                                icon: Icons.location_on_rounded,
                                color: ZizzrColors.primary,
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),

                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
                  decoration: const BoxDecoration(
                    color: Colors.white,
                    border: Border(top: BorderSide(color: ZizzrColors.border)),
                  ),
                  child: SizedBox(
                    height: 54,
                    child: ElevatedButton.icon(
                      onPressed:
                          isAccepting ||
                              pickupLatLng == null ||
                              destLatLng == null
                          ? null
                          : () => acceptRide(context, widget.rideId),
                      icon: const Icon(Icons.check_circle_outline_rounded),
                      label: const Text('Rit accepteren'),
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
