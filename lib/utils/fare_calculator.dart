class RidePricing {
  final String tariff;
  final double baseFare;
  final double perKm;
  final double minimumFare;
  final int freeWaitMinutes;
  final double perMinuteWaitRate;

  const RidePricing({
    required this.tariff,
    required this.baseFare,
    required this.perKm,
    required this.minimumFare,
    required this.freeWaitMinutes,
    required this.perMinuteWaitRate,
  });

  static const legacy = RidePricing(
    tariff: 'legacy',
    baseFare: 3,
    perKm: 20,
    minimumFare: 50,
    freeWaitMinutes: 2,
    perMinuteWaitRate: 5,
  );

  static const day = RidePricing(
    tariff: 'day',
    baseFare: 15,
    perKm: 22,
    minimumFare: 40,
    freeWaitMinutes: 3,
    perMinuteWaitRate: 5,
  );

  static const night = RidePricing(
    tariff: 'night',
    baseFare: 20,
    perKm: 25,
    minimumFare: 50,
    freeWaitMinutes: 3,
    perMinuteWaitRate: 5,
  );

  static RidePricing current({DateTime? now}) {
    final surinameTime = (now ?? DateTime.now())
        .toUtc()
        .subtract(const Duration(hours: 3));

    return surinameTime.hour >= 6 &&
            surinameTime.hour < 20
        ? day
        : night;
  }

  factory RidePricing.fromRide(
    Map<String, dynamic> ride,
  ) {
    final pricing = ride['pricing'];

    if (pricing is! Map) {
      return legacy;
    }

    return RidePricing(
      tariff: pricing['tariff'] as String,
      baseFare:
          (pricing['baseFare'] as num).toDouble(),
      perKm:
          (pricing['perKm'] as num).toDouble(),
      minimumFare:
          (pricing['minimumFare'] as num).toDouble(),
      freeWaitMinutes:
          (pricing['freeWaitMinutes'] as num).toInt(),
      perMinuteWaitRate:
          (pricing['perMinuteWaitRate'] as num)
              .toDouble(),
    );
  }

  String get label {
    switch (tariff) {
      case 'day':
        return 'Dagtarief';
      case 'night':
        return 'Nachttarief';
      default:
        return 'Standaardtarief';
    }
  }
}

class FareCalculator {
  static double estimateFare(
    double distanceKm, {
    RidePricing? pricing,
  }) {
    final rate = pricing ?? RidePricing.current();

    final price =
        rate.baseFare + rate.perKm * distanceKm;

    return price < rate.minimumFare
        ? rate.minimumFare
        : price;
  }

  static double liveFare(
    double distanceKm, {
    RidePricing? pricing,
  }) {
    return estimateFare(
      distanceKm,
      pricing: pricing,
    );
  }

  static double calculateWaitCost(
    Duration waitDuration, {
    RidePricing? pricing,
  }) {
    final rate = pricing ?? RidePricing.current();

    final waitMinutes =
        waitDuration.inSeconds / 60.0;

    final chargeableMinutes =
        waitMinutes - rate.freeWaitMinutes;

    if (chargeableMinutes <= 0) return 0;

    return chargeableMinutes *
        rate.perMinuteWaitRate;
  }
}