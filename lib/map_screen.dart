import 'services/zizzr_tile_config.dart';
import 'package:latlong2/latlong.dart';
import 'dart:async';
import 'services/zizzr_map_service.dart';

import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'utils/fare_calculator.dart';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';

import 'package:taxi_passenger/features/auth/login_screen.dart';
import 'features/auth/email_verification_dialog.dart';
import 'services/auth_service.dart';
import './features/passenger/ride_tracking_screen.dart';
import './features/passenger/passenger_history.dart';
import './infoscreen.dart';
import 'services/zizzr_api_service.dart';
import 'core/theme/zizzr_theme.dart';
import 'core/widgets/zizzr_wordmark.dart';
import 'core/widgets/zizzr_search_radar.dart';

class MapScreen extends StatefulWidget {
  const MapScreen({super.key});

  @override
  State<MapScreen> createState() => _MapScreenState();
}

class SearchResult {
  final String displayName;
  final double lat;
  final double lon;

  SearchResult({
    required this.displayName,
    required this.lat,
    required this.lon,
  });

  factory SearchResult.fromJson(Map<String, dynamic> json) {
    return SearchResult(
      displayName: json['display_name'],
      lat: double.parse(json['lat']),
      lon: double.parse(json['lon']),
    );
  }
}

class _MapScreenState extends State<MapScreen> {
  LatLng? currentLocation;
  LatLng? searchedLocation;

  List<LatLng> routePoints = [];

  double? routeDistance;
  double? routeDuration;

  final MapController mapController = MapController();
  final TextEditingController searchController = TextEditingController();

  List<SearchResult> results = [];
  bool isSearching = false;
  bool isOrdering = false;
  String orderingMessage = 'Prijs ophalen...';

  String? errorMessage;
  String? searchError;
  String? routeError;
  Timer? debounce;

  @override
  void initState() {
    super.initState();
    getLocation();
    _checkActiveRide();
  }

  /// Als de passagier al een lopende rit heeft (in welke fase dan ook),
  /// direct daarheen sturen in plaats van het zoekscherm te tonen. Dit
  /// vangt precies het scenario op waarbij de app was afgesloten terwijl
  /// een rit al geaccepteerd/gearriveerd/onderweg was.
  Future<bool> _checkActiveRide({bool recovery = false}) async {
    final user = FirebaseAuth.instance.currentUser;

    if (user == null) return false;

    try {
      final existingRide = await FirebaseFirestore.instance
          .collection('rides')
          .where('passengerId', isEqualTo: user.uid)
          .where(
            'status',
            whereIn: ['searching', 'accepted', 'arrived', 'started'],
          )
          .limit(1)
          .get(const GetOptions(source: Source.server))
          .timeout(const Duration(seconds: 10));

      if (!mounted) return false;

      if (FirebaseAuth.instance.currentUser?.uid != user.uid) {
        return false;
      }

      if (!recovery && isOrdering) return false;

      if (existingRide.docs.isEmpty) return false;

      final rideId = existingRide.docs.first.id;
      final existingStatus = existingRide.docs.first.data()['status'];

      if (recovery) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Je actieve rit is hersteld.')),
        );
      }

      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => existingStatus == 'searching'
              ? WaitingScreen(rideId: rideId)
              : RideTrackingScreen(rideId: rideId),
        ),
      );

      return true;
    } catch (e) {
      debugPrint('Check active ride error: $e');
      return false;
    }
  }

  @override
  void dispose() {
    debounce?.cancel();
    searchController.dispose();
    super.dispose();
  }

  Future<void> getLocation() async {
    setState(() => errorMessage = null);

    try {
      bool serviceEnabled = await Geolocator.isLocationServiceEnabled();

      if (!serviceEnabled) {
        setState(() => errorMessage = 'Locatieservices zijn uitgeschakeld');
        return;
      }

      LocationPermission permission = await Geolocator.checkPermission();

      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }

      if (permission == LocationPermission.denied) {
        setState(() => errorMessage = 'Locatie geweigerd');
        return;
      }

      if (permission == LocationPermission.deniedForever) {
        setState(() => errorMessage = 'Locatie permanent geweigerd');
        return;
      }

      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.bestForNavigation,
        ),
      );

      currentLocation = LatLng(position.latitude, position.longitude);

      if (!mounted) return;

      setState(() {});

      WidgetsBinding.instance.addPostFrameCallback((_) {
        mapController.move(currentLocation!, 15);
      });
    } catch (e) {
      setState(() => errorMessage = e.toString());
    }
  }

  int _searchRequestId = 0;

  Future<void> searchLocation(String query) async {
    final requestId = ++_searchRequestId;

    if (query.trim().isEmpty) {
      setState(() {
        results.clear();
        isSearching = false;
      });
      return;
    }

    setState(() {
      isSearching = true;
      searchError = null;
    });

    try {
      final data = await ZizzrMapService.searchAddress(query);

      if (!mounted || requestId != _searchRequestId) return;

      setState(() {
        results = data.map((e) => SearchResult.fromJson(e)).toList();
        isSearching = false;
      });
    } catch (e) {
      if (!mounted || requestId != _searchRequestId) return;

      setState(() {
        isSearching = false;
        searchError = 'Controleer je verbinding en probeer opnieuw.';
      });
    }
  }

  int _routeRequestId = 0;

  Future<void> getRoute(LatLng start, LatLng end) async {
    final requestId = ++_routeRequestId;
    setState(() => routeError = null);

    try {
      final data = await ZizzrMapService.getRoute(
        pickupLatitude: start.latitude,
        pickupLongitude: start.longitude,
        destinationLatitude: end.latitude,
        destinationLongitude: end.longitude,
      );

      if (!mounted || requestId != _routeRequestId) return;

      setState(() {
        routePoints = ZizzrMapService.routePoints(data);
        routeDistance = (data['distanceKm'] as num).toDouble() * 1000;
        routeDuration = (data['durationSeconds'] as num).toDouble();
      });
    } catch (e) {
      if (!mounted || requestId != _routeRequestId) return;

      setState(
        () => routeError = 'Controleer je verbinding en probeer opnieuw.',
      );
    }
  }

  Future<void> orderTaxi() async {
    if (isOrdering) return;

    if (currentLocation == null || searchedLocation == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Kies eerst een bestemming')),
      );
      return;
    }

    final pickup = currentLocation!;
    final destination = searchedLocation!;
    bool confirmationSent = false;

    setState(() {
      isOrdering = true;
      orderingMessage = 'Prijs ophalen...';
    });

    try {
      User? user = FirebaseAuth.instance.currentUser;

      if (user == null) {
        await Navigator.push(
          context,
          MaterialPageRoute(builder: (_) => const LoginScreen()),
        );

        if (!mounted) return;

        user = FirebaseAuth.instance.currentUser;

        if (user == null) return;
      }

      final quote = await ZizzrApiService.createRide(
        pickupLatitude: pickup.latitude,
        pickupLongitude: pickup.longitude,
        destinationLatitude: destination.latitude,
        destinationLongitude: destination.longitude,
        quoteOnly: true,
      );

      if (!mounted) return;

      Map<String, dynamic> result = quote;

      if (quote['existing'] != true) {
        final pricing = RidePricing.fromRide(quote);
        final price = (quote['price'] as num).toDouble();
        final distanceKm = (quote['distanceKm'] as num).toDouble();

        final confirmed = await showDialog<bool>(
          context: context,
          builder: (dialogContext) => AlertDialog(
            scrollable: true,
            title: const Text('Bevestig je rit'),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(pricing.label),
                const SizedBox(height: 8),
                Text(
                  'SRD ${price.toStringAsFixed(2)}',
                  style: const TextStyle(
                    fontSize: 28,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: 12),
                Text('Afstand: ${distanceKm.toStringAsFixed(2)} km'),
                Text('Startprijs: SRD ${pricing.baseFare.toStringAsFixed(2)}'),
                Text('Per km: SRD ${pricing.perKm.toStringAsFixed(2)}'),
                Text(
                  'Minimumprijs: SRD ${pricing.minimumFare.toStringAsFixed(2)}',
                ),
                const SizedBox(height: 8),
                Text(
                  'Eerste ${pricing.freeWaitMinutes} minuten '
                  'wachten gratis.',
                ),
                Text(
                  'Daarna SRD '
                  '${pricing.perMinuteWaitRate.toStringAsFixed(2)}/min.',
                ),
                const SizedBox(height: 12),
                const SizedBox(height: 12),
                const Text(
                  'Let op: zodra een chauffeur je rit heeft '
                  'geaccepteerd, kun je deze niet meer zelf annuleren.',
                  style: TextStyle(
                    color: Colors.red,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(dialogContext, false),
                child: const Text('Annuleren'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(dialogContext, true),
                child: const Text('Bevestigen'),
              ),
            ],
          ),
        );

        if (!mounted || confirmed != true) return;

        setState(() {
          orderingMessage = 'Taxi bestellen...';
        });

        confirmationSent = true;
        result = await ZizzrApiService.createRide(
          pickupLatitude: pickup.latitude,
          pickupLongitude: pickup.longitude,
          destinationLatitude: destination.latitude,
          destinationLongitude: destination.longitude,
          expectedPricing: pricing.tariff,
          expectedPrice: price,
        );
      }

      if (!mounted) return;

      final rideId = result['rideId'] as String;
      final status = result['status'] as String;

      if (result['existing'] == true) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Je hebt al een actieve rit')),
        );
      }

      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => status == 'searching'
              ? WaitingScreen(rideId: rideId)
              : RideTrackingScreen(rideId: rideId),
        ),
      );
    } on ZizzrApiException catch (e) {
      if (!mounted) return;

      final uncertainResult =
          e.statusCode == 408 ||
          e.statusCode >= 500 ||
          (e.statusCode >= 200 && e.statusCode < 300);

      if (confirmationSent && uncertainResult) {
        setState(() {
          orderingMessage = 'Rit controleren...';
        });

        final recovered = await _checkActiveRide(recovery: true);

        if (!mounted || recovered) return;

        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Geen ritbevestiging ontvangen. '
              'Controleer je verbinding en probeer opnieuw.',
            ),
          ),
        );

        return;
      }

      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(e.message)));
    } catch (e) {
      debugPrint('Order taxi error: $e');

      if (!mounted) return;

      if (confirmationSent) {
        setState(() {
          orderingMessage = 'Rit controleren...';
        });

        final recovered = await _checkActiveRide(recovery: true);

        if (!mounted || recovered) return;
      }

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            confirmationSent
                ? 'Geen ritbevestiging ontvangen. '
                      'Controleer je verbinding en probeer opnieuw.'
                : 'Prijs ophalen mislukt. Probeer opnieuw.',
          ),
        ),
      );
    } finally {
      if (mounted) {
        setState(() => isOrdering = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    if (errorMessage != null) {
      return Scaffold(
        appBar: AppBar(title: const ZizzrWordmark()),
        body: SafeArea(
          child: Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  const Icon(
                    Icons.location_off_outlined,
                    size: 64,
                    color: ZizzrColors.danger,
                  ),
                  const SizedBox(height: 20),
                  Text(
                    'Locatie niet beschikbaar',
                    style: theme.textTheme.titleLarge,
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 12),
                  Text(errorMessage!, textAlign: TextAlign.center),
                  const SizedBox(height: 24),
                  ElevatedButton.icon(
                    onPressed: getLocation,
                    icon: const Icon(Icons.refresh),
                    label: const Text('Probeer opnieuw'),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    }

    if (currentLocation == null) {
      return Scaffold(
        appBar: AppBar(title: const ZizzrWordmark()),
        body: const Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              CircularProgressIndicator(),
              SizedBox(height: 20),
              Text('Je locatie wordt opgehaald...'),
            ],
          ),
        ),
      );
    }

    final hasRoute =
        searchedLocation != null &&
        routeDistance != null &&
        routeDuration != null &&
        routePoints.isNotEmpty;

    final pricing = RidePricing.current();
    final estimatedFare = hasRoute
        ? FareCalculator.estimateFare(routeDistance! / 1000, pricing: pricing)
        : 0.0;

    return Scaffold(
      backgroundColor: Colors.white,

      appBar: AppBar(
        title: const ZizzrWordmark(),
        actions: [
          StreamBuilder<User?>(
            stream: FirebaseAuth.instance.authStateChanges(),
            builder: (context, snapshot) {
              final user = snapshot.data;

              if (user == null) {
                return TextButton.icon(
                  onPressed: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(builder: (_) => const LoginScreen()),
                    );
                  },
                  icon: const Icon(Icons.login_rounded),
                  label: const Text('Inloggen'),
                );
              }

              return Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(
                    tooltip: 'Mijn ritten',
                    icon: const Icon(Icons.history_rounded),
                    onPressed: () {
                      Navigator.push(
                        context,
                        MaterialPageRoute(
                          builder: (_) => const PassengerHistoryScreen(),
                        ),
                      );
                    },
                  ),
                  PopupMenuButton<String>(
                    tooltip: 'Mijn account',
                    icon: const CircleAvatar(
                      radius: 17,
                      backgroundColor: ZizzrColors.background,
                      child: Icon(
                        Icons.person_outline_rounded,
                        color: ZizzrColors.primary,
                      ),
                    ),
                    onSelected: (value) async {
                      if (value == 'logout') {
                        await FirebaseAuth.instance.signOut();
                      } else if (value == 'verify_email') {
                        await showEmailVerificationDialog(
                          context,
                          AuthService(),
                        );
                      } else if (value == 'profile') {
                        Navigator.push(
                          context,
                          MaterialPageRoute(builder: (_) => const TestScreen()),
                        );
                      }
                    },
                    itemBuilder: (_) => [
                      PopupMenuItem<String>(
                        enabled: false,
                        child: Text(user.email ?? 'Mijn account'),
                      ),
                      const PopupMenuItem(
                        value: 'profile',
                        child: Text('Mijn profiel'),
                      ),
                      const PopupMenuItem(
                        value: 'verify_email',
                        child: Text('E-mail verifiëren'),
                      ),
                      const PopupMenuItem(
                        value: 'logout',
                        child: Text('Uitloggen'),
                      ),
                    ],
                  ),
                  const SizedBox(width: 8),
                ],
              );
            },
          ),
        ],
      ),

      body: SafeArea(
        top: false,
        child: Column(
          children: [
            // KAART
            Expanded(
              child: Stack(
                children: [
                  FlutterMap(
                    mapController: mapController,
                    options: MapOptions(
                      initialCenter: currentLocation!,
                      initialZoom: 15,
                    ),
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
                              color: ZizzrColors.primary,
                            ),
                        ],
                      ),
                      MarkerLayer(
                        markers: [
                          Marker(
                            point: currentLocation!,
                            width: 48,
                            height: 48,
                            child: Container(
                              decoration: BoxDecoration(
                                shape: BoxShape.circle,
                                color: ZizzrColors.accent.withValues(
                                  alpha: 0.25,
                                ),
                              ),
                              child: Center(
                                child: Container(
                                  width: 20,
                                  height: 20,
                                  decoration: BoxDecoration(
                                    color: ZizzrColors.primary,
                                    shape: BoxShape.circle,
                                    border: Border.all(
                                      color: Colors.white,
                                      width: 3,
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                          if (searchedLocation != null)
                            Marker(
                              point: searchedLocation!,
                              width: 44,
                              height: 44,
                              child: const Icon(
                                Icons.location_on_rounded,
                                color: ZizzrColors.success,
                                size: 42,
                              ),
                            ),
                        ],
                      ),
                      const ZizzrMapAttribution(),
                    ],
                  ),

                  // Huidige locatie
                  Positioned(
                    top: 16,
                    left: 16,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 10,
                      ),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(30),
                        boxShadow: [
                          BoxShadow(
                            color: Colors.black.withValues(alpha: 0.08),
                            blurRadius: 12,
                          ),
                        ],
                      ),
                      child: const Row(
                        children: [
                          Icon(
                            Icons.circle,
                            size: 10,
                            color: ZizzrColors.success,
                          ),
                          SizedBox(width: 8),
                          Text(
                            'Je huidige locatie',
                            style: TextStyle(
                              fontWeight: FontWeight.w600,
                              fontSize: 12,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),

                  // Centreer de kaart
                  Positioned(
                    right: 16,
                    bottom: 44,
                    child: FloatingActionButton.small(
                      heroTag: 'passenger-location',
                      tooltip: 'Mijn locatie',
                      onPressed: () {
                        mapController.move(currentLocation!, 15);
                      },
                      child: const Icon(Icons.my_location_rounded),
                    ),
                  ),
                ],
              ),
            ),

            // ONDERSTE BESTELKAART
            Flexible(
              flex: 2,
              child: Container(
                width: double.infinity,
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: const BorderRadius.vertical(
                    top: Radius.circular(28),
                  ),
                  boxShadow: [
                    BoxShadow(
                      color: Colors.black.withValues(alpha: 0.08),
                      blurRadius: 24,
                      offset: const Offset(0, -5),
                    ),
                  ],
                ),
                child: SingleChildScrollView(
                  padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Center(
                        child: Container(
                          width: 36,
                          height: 4,
                          decoration: BoxDecoration(
                            color: ZizzrColors.border,
                            borderRadius: BorderRadius.circular(10),
                          ),
                        ),
                      ),

                      const SizedBox(height: 16),

                      Text(
                        'Welkom bij Zizzr',
                        style: theme.textTheme.bodySmall,
                      ),

                      const SizedBox(height: 4),

                      Text(
                        'Waar gaan we naartoe?',
                        style: theme.textTheme.headlineMedium,
                      ),

                      const SizedBox(height: 16),

                      TextField(
                        controller: searchController,
                        textInputAction: TextInputAction.search,
                        decoration: InputDecoration(
                          hintText: 'Zoek je bestemming',
                          prefixIcon: const Icon(Icons.search_rounded),
                          suffixIcon: searchController.text.isNotEmpty
                              ? IconButton(
                                  tooltip: 'Wis bestemming',
                                  icon: const Icon(Icons.close_rounded),
                                  onPressed: () {
                                    debounce?.cancel();
                                    _searchRequestId++;
                                    _routeRequestId++;
                                    searchController.clear();

                                    setState(() {
                                      results.clear();
                                      searchError = null;
                                      routeError = null;
                                      isSearching = false;
                                      searchedLocation = null;
                                      routePoints.clear();
                                      routeDistance = null;
                                      routeDuration = null;
                                    });

                                    mapController.move(currentLocation!, 15);
                                  },
                                )
                              : null,
                        ),
                        onChanged: (value) {
                          debounce?.cancel();
                          _searchRequestId++;
                          _routeRequestId++;

                          setState(() {
                            results.clear();
                            isSearching = false;
                            searchedLocation = null;
                            routePoints.clear();
                            routeDistance = null;
                            routeDuration = null;
                            searchError = null;
                            routeError = null;
                          });

                          final query = value.trim();

                          if (query.length >= 3) {
                            debounce = Timer(
                              const Duration(milliseconds: 600),
                              () {
                                if (!mounted) return;
                                searchLocation(query);
                              },
                            );
                          }
                        },
                        onSubmitted: (value) {
                          debounce?.cancel();
                          searchLocation(value.trim());
                        },
                      ),

                      if (searchError != null)
                        Text(
                          'Zoeken mislukt: $searchError',
                          style: const TextStyle(color: Colors.red),
                        ),

                      if (routeError != null)
                        Text(
                          'Route ophalen mislukt: $routeError',
                          style: const TextStyle(color: Colors.red),
                        ),

                      if (isSearching)
                        const Padding(
                          padding: EdgeInsets.only(top: 8),
                          child: LinearProgressIndicator(),
                        ),

                      if (results.isNotEmpty)
                        ConstrainedBox(
                          constraints: const BoxConstraints(maxHeight: 160),
                          child: ListView.separated(
                            shrinkWrap: true,
                            padding: const EdgeInsets.only(top: 8),
                            itemCount: results.length,
                            separatorBuilder: (_, _) =>
                                const Divider(height: 1),
                            itemBuilder: (context, index) {
                              final item = results[index];

                              return ListTile(
                                contentPadding: EdgeInsets.zero,
                                leading: const Icon(Icons.location_on_outlined),
                                title: Text(
                                  item.displayName,
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                  style: const TextStyle(fontSize: 13),
                                ),
                                trailing: const Icon(
                                  Icons.chevron_right_rounded,
                                ),
                                onTap: () async {
                                  final location = LatLng(item.lat, item.lon);

                                  debounce?.cancel();
                                  _searchRequestId++;
                                  _routeRequestId++;

                                  FocusScope.of(context).unfocus();

                                  setState(() {
                                    searchedLocation = location;
                                    isSearching = false;
                                    searchError = null;
                                    routeError = null;
                                    searchController.text = item.displayName;
                                    results.clear();
                                    routePoints.clear();
                                    routeDistance = null;
                                    routeDuration = null;
                                  });

                                  await getRoute(currentLocation!, location);

                                  if (!mounted) return;

                                  if (routePoints.isNotEmpty) {
                                    mapController.fitCamera(
                                      CameraFit.bounds(
                                        bounds: LatLngBounds.fromPoints(
                                          routePoints,
                                        ),
                                        padding: const EdgeInsets.all(50),
                                      ),
                                    );
                                  }
                                },
                              );
                            },
                          ),
                        ),

                      const SizedBox(height: 16),

                      if (hasRoute) ...[
                        Container(
                          padding: const EdgeInsets.all(14),
                          decoration: BoxDecoration(
                            color: ZizzrColors.background,
                            borderRadius: BorderRadius.circular(18),
                            border: Border.all(color: ZizzrColors.border),
                          ),
                          child: Row(
                            children: [
                              Container(
                                width: 52,
                                height: 52,
                                decoration: BoxDecoration(
                                  color: ZizzrColors.accent.withValues(
                                    alpha: 0.20,
                                  ),
                                  borderRadius: BorderRadius.circular(14),
                                ),
                                child: const Icon(
                                  Icons.local_taxi_rounded,
                                  size: 30,
                                  color: ZizzrColors.primary,
                                ),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      'Zizzr Standard',
                                      style: theme.textTheme.titleMedium,
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      '${(routeDistance! / 1000).toStringAsFixed(2)} km'
                                      ' · '
                                      '${(routeDuration! / 60).ceil()} min\n'
                                      '${pricing.label} · SRD ${pricing.perKm.toStringAsFixed(0)}/km\n'
                                      '${pricing.freeWaitMinutes} min gratis wachten',
                                      style: theme.textTheme.bodySmall,
                                    ),
                                  ],
                                ),
                              ),
                              Text(
                                'SRD ${estimatedFare.toStringAsFixed(2)}',
                                style: const TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 12),
                      ] else
                        Row(
                          children: [
                            const Icon(
                              Icons.my_location_rounded,
                              size: 17,
                              color: ZizzrColors.success,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                'Vertrek vanaf je huidige locatie',
                                style: theme.textTheme.bodySmall,
                              ),
                            ),
                          ],
                        ),

                      const SizedBox(height: 16),

                      SizedBox(
                        width: double.infinity,
                        child: ElevatedButton(
                          onPressed: hasRoute && !isOrdering ? orderTaxi : null,
                          child: isOrdering
                              ? Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    const SizedBox(
                                      width: 20,
                                      height: 20,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    ),
                                    const SizedBox(width: 12),
                                    Flexible(child: Text(orderingMessage)),
                                  ],
                                )
                              : const Text('Bestel een Zizzr'),
                        ),
                      ),

                      if (isOrdering) ...[
                        const SizedBox(height: 10),
                        const Text(
                          'Even geduld. Verbinding maken met Zizzr '
                          'kan soms iets langer duren.',
                          textAlign: TextAlign.center,
                          style: TextStyle(fontSize: 12),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class WaitingScreen extends StatefulWidget {
  final String rideId;

  const WaitingScreen({super.key, required this.rideId});

  @override
  State<WaitingScreen> createState() => _WaitingScreenState();
}

class _WaitingScreenState extends State<WaitingScreen> {
  late Stream<DocumentSnapshot<Map<String, dynamic>>> _rideStream;

  bool _isCancelling = false;
  bool _isNavigating = false;

  @override
  void initState() {
    super.initState();
    _loadRideStream();
  }

  void _loadRideStream() {
    _rideStream = FirebaseFirestore.instance
        .collection('rides')
        .doc(widget.rideId)
        .snapshots();
  }

  void _goHome() {
    if (!mounted) return;

    Navigator.popUntil(context, (route) => route.isFirst);
  }

  Future<void> _confirmCancel() async {
    if (_isCancelling || _isNavigating) return;

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Rit annuleren?'),
        content: const Text('Wil je stoppen met zoeken naar een chauffeur?'),
        actions: [
          TextButton(
            onPressed: () {
              Navigator.pop(dialogContext, false);
            },
            child: const Text('Blijven zoeken'),
          ),
          TextButton(
            onPressed: () {
              Navigator.pop(dialogContext, true);
            },
            style: TextButton.styleFrom(foregroundColor: ZizzrColors.danger),
            child: const Text('Ja, annuleer'),
          ),
        ],
      ),
    );

    if (!mounted || confirmed != true || _isCancelling || _isNavigating) {
      return;
    }

    await _cancelRide();
  }

  Future<void> _cancelRide() async {
    if (_isCancelling || _isNavigating) return;

    setState(() => _isCancelling = true);

    try {
      await ZizzrApiService.cancelPassengerRide(rideId: widget.rideId);

      if (!mounted) return;

      _goHome();
    } on ZizzrApiException catch (e) {
      if (!mounted) return;

      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(e.message)));
    } catch (e) {
      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Annuleren mislukt. Probeer opnieuw.')),
      );
    } finally {
      if (mounted) {
        setState(() => _isCancelling = false);
      }
    }
  }

  void _openRideTracking() {
    if (_isNavigating || _isCancelling) return;

    _isNavigating = true;

    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;

      Navigator.pushReplacement(
        context,
        MaterialPageRoute(
          builder: (_) => RideTrackingScreen(rideId: widget.rideId),
        ),
      );
    });
  }

  Widget _messageScreen({
    required IconData icon,
    required Color color,
    required String title,
    required String message,
    required String buttonText,
    required VoidCallback onPressed,
  }) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          children: [
            Icon(icon, size: 64, color: color),
            const SizedBox(height: 20),
            Text(
              title,
              style: Theme.of(context).textTheme.titleLarge,
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 12),
            Text(message, textAlign: TextAlign.center),
            const SizedBox(height: 24),
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                onPressed: onPressed,
                child: Text(buttonText),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _searchingContent() {
    final theme = Theme.of(context);

    return Column(
      children: [
        Expanded(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: Column(
                children: [
                  const ZizzrSearchRadar(),

                  const SizedBox(height: 28),

                  Text(
                    'We zoeken je chauffeur',
                    style: theme.textTheme.headlineMedium,
                    textAlign: TextAlign.center,
                  ),

                  const SizedBox(height: 12),

                  Text(
                    'We zoeken een beschikbare chauffeur '
                    'in jouw omgeving.',
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: ZizzrColors.textSecondary,
                    ),
                    textAlign: TextAlign.center,
                  ),

                  const SizedBox(height: 24),

                  ClipRRect(
                    borderRadius: BorderRadius.circular(10),
                    child: const LinearProgressIndicator(
                      minHeight: 4,
                      color: ZizzrColors.success,
                      backgroundColor: ZizzrColors.border,
                    ),
                  ),

                  const SizedBox(height: 24),

                  Container(
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: ZizzrColors.background,
                      borderRadius: BorderRadius.circular(18),
                      border: Border.all(color: ZizzrColors.border),
                    ),
                    child: Row(
                      children: [
                        Container(
                          width: 52,
                          height: 52,
                          decoration: BoxDecoration(
                            color: ZizzrColors.accent.withValues(alpha: 0.20),
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: const Icon(
                            Icons.local_taxi_rounded,
                            size: 28,
                            color: ZizzrColors.primary,
                          ),
                        ),

                        const SizedBox(width: 14),

                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Zizzr Standard',
                                style: theme.textTheme.titleMedium,
                              ),
                              const SizedBox(height: 4),
                              Text(
                                'Wachten op acceptatie',
                                style: theme.textTheme.bodySmall,
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),

                  const SizedBox(height: 24),

                  const Row(
                    children: [
                      Icon(
                        Icons.check_circle_rounded,
                        color: ZizzrColors.success,
                        size: 22,
                      ),
                      SizedBox(width: 12),
                      Expanded(child: Text('Ritaanvraag ontvangen')),
                    ],
                  ),

                  const SizedBox(height: 16),

                  const Row(
                    children: [
                      SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: ZizzrColors.success,
                        ),
                      ),
                      SizedBox(width: 12),
                      Expanded(child: Text('Chauffeur zoeken...')),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),

        Padding(
          padding: const EdgeInsets.fromLTRB(24, 12, 24, 20),
          child: SizedBox(
            width: double.infinity,
            child: OutlinedButton.icon(
              onPressed: _isCancelling ? null : _confirmCancel,
              style: OutlinedButton.styleFrom(
                foregroundColor: ZizzrColors.danger,
                side: const BorderSide(color: ZizzrColors.danger),
              ),
              icon: _isCancelling
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.close_rounded),
              label: Text(
                _isCancelling ? 'Bezig met annuleren...' : 'Annuleer rit',
              ),
            ),
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      child: Scaffold(
        backgroundColor: Colors.white,
        appBar: AppBar(
          automaticallyImplyLeading: false,
          title: const ZizzrWordmark(),
          actions: [
            Padding(
              padding: const EdgeInsets.only(right: 20),
              child: Icon(Icons.shield_outlined, color: ZizzrColors.success),
            ),
          ],
        ),
        body: SafeArea(
          top: false,
          child: StreamBuilder<DocumentSnapshot<Map<String, dynamic>>>(
            stream: _rideStream,
            builder: (context, snapshot) {
              if (snapshot.hasError) {
                return _messageScreen(
                  icon: Icons.wifi_off_rounded,
                  color: ZizzrColors.textSecondary,
                  title: 'Verbinding onderbroken',
                  message:
                      'We kunnen je ritstatus momenteel '
                      'niet ophalen. Je rit is niet '
                      'automatisch geannuleerd.',
                  buttonText: 'Probeer opnieuw',
                  onPressed: () {
                    setState(_loadRideStream);
                  },
                );
              }

              if (!snapshot.hasData) {
                return const Center(child: CircularProgressIndicator());
              }

              final data = snapshot.data!.data();

              if (data == null) {
                return _messageScreen(
                  icon: Icons.info_outline_rounded,
                  color: ZizzrColors.textSecondary,
                  title: 'Rit niet gevonden',
                  message: 'Deze rit is niet meer beschikbaar.',
                  buttonText: 'Terug naar home',
                  onPressed: _goHome,
                );
              }

              final status = data['status'];

              if (status == 'cancelled') {
                return _messageScreen(
                  icon: Icons.cancel_outlined,
                  color: ZizzrColors.danger,
                  title: 'Rit geannuleerd',
                  message:
                      'Je kunt op ieder moment '
                      'een nieuwe Zizzr bestellen.',
                  buttonText: 'Terug naar home',
                  onPressed: _goHome,
                );
              }

              if (status == 'accepted' ||
                  status == 'arrived' ||
                  status == 'started' ||
                  status == 'completed') {
                _openRideTracking();

                return const Center(child: CircularProgressIndicator());
              }

              return _searchingContent();
            },
          ),
        ),
      ),
    );
  }
}
