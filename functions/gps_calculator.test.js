"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");


const {
  calculateDistanceKm,
  isPlausibleMovement,
  isAcceptableGpsAccuracy,
  validateGpsMovement,
} = require("./gps_calculator");

test("Zelfde GPS-punt geeft 0 km", () => {
  const distance = calculateDistanceKm(
      5.82, -55.20,
      5.82, -55.20,
  );

  assert.equal(distance, 0);
});

test("100 meter noord geeft ongeveer 0.1001 km", () => {
  const distance = calculateDistanceKm(
      5.82, -55.20,
      5.8209, -55.20,
  );

  assert.ok(Math.abs(distance - 0.1001) < 0.001);
});

test("Afstand is gelijk in beide richtingen", () => {
  const forward = calculateDistanceKm(
      5.82, -55.20,
      5.83, -55.21,
  );

  const backward = calculateDistanceKm(
      5.83, -55.21,
      5.82, -55.20,
  );

  assert.ok(Math.abs(forward - backward) < 0.000001);
});

test("Ongeldige latitude wordt geweigerd", () => {
  assert.throws(() => {
    calculateDistanceKm(95, -55.20, 5.82, -55.20);
  });
});

test("Ongeldige longitude wordt geweigerd", () => {
  assert.throws(() => {
    calculateDistanceKm(5.82, -200, 5.83, -55.20);
  });
});

test("Tekst als GPS-coördinaat wordt geweigerd", () => {
  assert.throws(() => {
    calculateDistanceKm("5.82", -55.20, 5.83, -55.20);
  });
});

test("NaN wordt geweigerd", () => {
  assert.throws(() => {
    calculateDistanceKm(NaN, -55.20, 5.83, -55.20);
  });
});

test("Normale snelheid van 50 km/u wordt toegestaan", () => {
  assert.equal(
      isPlausibleMovement(0.5, 36),
      true,
  );
});

test("GPS-sprong van 300 km/u wordt geweigerd", () => {
  assert.equal(
      isPlausibleMovement(1, 12),
      false,
  );
});

test("Stilstand wordt toegestaan", () => {
  assert.equal(
      isPlausibleMovement(0, 10),
      true,
  );
});

test("Tijdsverschil van 0 seconden wordt geweigerd", () => {
  assert.equal(
      isPlausibleMovement(0.1, 0),
      false,
  );
});

test("Negatieve afstand wordt geweigerd", () => {
  assert.equal(
      isPlausibleMovement(-1, 10),
      false,
  );
});

test("GPS-nauwkeurigheid van 10 meter wordt toegestaan", () => {
  assert.equal(isAcceptableGpsAccuracy(10), true);
});

test("GPS-nauwkeurigheid van 30 meter wordt toegestaan", () => {
  assert.equal(isAcceptableGpsAccuracy(30), true);
});

test("GPS-nauwkeurigheid van 100 meter wordt geweigerd", () => {
  assert.equal(isAcceptableGpsAccuracy(100), false);
});

test("Negatieve GPS-nauwkeurigheid wordt geweigerd", () => {
  assert.equal(isAcceptableGpsAccuracy(-5), false);
});

test("Ongeldige GPS-nauwkeurigheid wordt geweigerd", () => {
  assert.equal(isAcceptableGpsAccuracy(NaN), false);
});

test("Geldige GPS-beweging wordt geaccepteerd", () => {
  const previous = {
    lat: 5.82,
    lng: -55.20,
    accuracy: 10,
  };

  const current = {
    lat: 5.8209,
    lng: -55.20,
    accuracy: 8,
  };

  const result = validateGpsMovement(previous, current, 10);

  assert.equal(result.valid, true);
  assert.equal(result.reason, "accepted");
  assert.ok(Math.abs(result.distanceKm - 0.1001) < 0.001);
});

test("Slechte GPS-nauwkeurigheid wordt geweigerd", () => {
  const previous = {
    lat: 5.82,
    lng: -55.20,
    accuracy: 10,
  };

  const current = {
    lat: 5.8209,
    lng: -55.20,
    accuracy: 100,
  };

  const result = validateGpsMovement(previous, current, 10);

  assert.equal(result.valid, false);
  assert.equal(result.reason, "poor-accuracy");
  assert.equal(result.distanceKm, 0);
});

test("Onmogelijke GPS-sprong wordt geweigerd", () => {
  const previous = {
    lat: 5.82,
    lng: -55.20,
    accuracy: 10,
  };

  const current = {
    lat: 5.83,
    lng: -55.20,
    accuracy: 10,
  };

  const result = validateGpsMovement(previous, current, 5);

  assert.equal(result.valid, false);
  assert.equal(result.reason, "implausible-movement");
  assert.equal(result.distanceKm, 0);
});

test("Ontbrekende GPS-positie wordt geweigerd", () => {
  const current = {
    lat: 5.82,
    lng: -55.20,
    accuracy: 10,
  };

  const result = validateGpsMovement(null, current, 10);

  assert.equal(result.valid, false);
  assert.equal(result.reason, "missing-position");
});

test("Ongeldige GPS-coördinaten worden geweigerd", () => {
  const previous = {
    lat: 5.82,
    lng: -55.20,
    accuracy: 10,
  };

  const current = {
    lat: 95,
    lng: -55.20,
    accuracy: 10,
  };

  const result = validateGpsMovement(previous, current, 10);

  assert.equal(result.valid, false);
  assert.equal(result.reason, "invalid-coordinates");
});

test("GPS-ruis van ongeveer 3 meter wordt genegeerd", () => {
  const previous = {
    lat: 5.8500,
    lng: -55.2000,
    accuracy: 10,
  };

  const current = {
    lat: 5.850027,
    lng: -55.2000,
    accuracy: 10,
  };

  const result = validateGpsMovement(previous, current, 10);

  assert.equal(result.valid, true);
  assert.equal(result.reason, "gps-noise-ignored");
  assert.equal(result.distanceKm, 0);
});

test("GPS-ruis met tijdsverschil van 0 seconden wordt geweigerd", () => {
  const previous = {
    lat: 5.8500,
    lng: -55.2000,
    accuracy: 10,
  };

  const current = {
    lat: 5.850027,
    lng: -55.2000,
    accuracy: 10,
  };

  const result = validateGpsMovement(previous, current, 0);

  assert.equal(result.valid, false);
  assert.equal(result.reason, "invalid-elapsed-time");
  assert.equal(result.distanceKm, 0);
});
