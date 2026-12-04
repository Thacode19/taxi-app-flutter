import 'package:flutter_test/flutter_test.dart';
import 'package:taxi_passenger/utils/fare_calculator.dart';

void main() {
  test('Dagtarief minimumprijs', () {
    expect(FareCalculator.estimateFare(1, pricing: RidePricing.day), 40);
  });

  test('Dagtarief 5 km', () {
    expect(FareCalculator.liveFare(5, pricing: RidePricing.day), 125);
  });

  test('Nachttarief minimumprijs', () {
    expect(FareCalculator.estimateFare(1, pricing: RidePricing.night), 50);
  });

  test('Nachttarief 5 km', () {
    expect(FareCalculator.liveFare(5, pricing: RidePricing.night), 145);
  });

  test('Drie minuten gratis wachten', () {
    expect(
      FareCalculator.calculateWaitCost(
        const Duration(minutes: 3),
        pricing: RidePricing.day,
      ),
      0,
    );
  });

  test('Vijf minuten wachten', () {
    expect(
      FareCalculator.calculateWaitCost(
        const Duration(minutes: 5),
        pricing: RidePricing.night,
      ),
      10,
    );
  });

  test('Oude rit behoudt legacy tarief', () {
    final pricing = RidePricing.fromRide({});

    expect(FareCalculator.liveFare(5, pricing: pricing), 103);

    expect(
      FareCalculator.calculateWaitCost(
        const Duration(minutes: 3),
        pricing: pricing,
      ),
      5,
    );
  });

  test('Suriname 05:59 nachttarief', () {
    expect(
      RidePricing.current(now: DateTime.utc(2026, 12, 2, 8, 59)).tariff,
      'night',
    );
  });

  test('Suriname 06:00 dagtarief', () {
    expect(
      RidePricing.current(now: DateTime.utc(2026, 12, 2, 9)).tariff,
      'day',
    );
  });

  test('Suriname 19:59 dagtarief', () {
    expect(
      RidePricing.current(now: DateTime.utc(2026, 12, 2, 22, 59)).tariff,
      'day',
    );
  });

  test('Suriname 20:00 nachttarief', () {
    expect(
      RidePricing.current(now: DateTime.utc(2026, 12, 2, 23)).tariff,
      'night',
    );
  });

  test('Opgeslagen dagtarief blijft behouden', () {
    final pricing = RidePricing.fromRide({
      'pricing': {
        'tariff': 'day',
        'baseFare': 15,
        'perKm': 22,
        'minimumFare': 40,
        'freeWaitMinutes': 3,
        'perMinuteWaitRate': 5,
      },
    });

    final total =
        FareCalculator.liveFare(5, pricing: pricing) +
        FareCalculator.calculateWaitCost(
          const Duration(minutes: 5),
          pricing: pricing,
        );

    expect(total, 135);
  });
}
