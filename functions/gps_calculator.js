"use strict";

const EARTH_RADIUS_KM = 6371.0088;

/**
 * Berekent de afstand tussen twee GPS-punten met de Haversine-formule.
 *
 * @param {number} lat1 Breedtegraad van het eerste punt.
 * @param {number} lng1 Lengtegraad van het eerste punt.
 * @param {number} lat2 Breedtegraad van het tweede punt.
 * @param {number} lng2 Lengtegraad van het tweede punt.
 * @return {number} Afstand tussen beide punten in kilometers.
 */
function calculateDistanceKm(lat1, lng1, lat2, lng2) {
  const coordinates = [lat1, lng1, lat2, lng2];

  if (!coordinates.every(Number.isFinite)) {
    throw new Error("GPS-coördinaten moeten getallen zijn.");
  }

  if (
    Math.abs(lat1) > 90 ||
    Math.abs(lat2) > 90 ||
    Math.abs(lng1) > 180 ||
    Math.abs(lng2) > 180
  ) {
    throw new Error("GPS-coördinaten buiten geldig bereik.");
  }

  const toRadians = (degrees) => degrees * Math.PI / 180;

  const deltaLat = toRadians(lat2 - lat1);
  const deltaLng = toRadians(lng2 - lng1);

  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) *
    Math.cos(toRadians(lat2)) *
    Math.sin(deltaLng / 2) ** 2;

  const c = 2 * Math.atan2(
      Math.sqrt(Math.min(1, Math.max(0, a))),
      Math.sqrt(1 - Math.min(1, Math.max(0, a))),
  );

  return EARTH_RADIUS_KM * c;
}

/**
 * Controleert of een GPS-verplaatsing een plausibele snelheid heeft.
 * Dit is een eerste filter, geen volledige fraudedetectie.
 *
 * @param {number} distanceKm Afgelegde afstand in kilometers.
 * @param {number} elapsedSeconds Verstreken tijd in seconden.
 * @return {boolean} True als de snelheid binnen de limiet valt.
 */
function isPlausibleMovement(distanceKm, elapsedSeconds) {
  const MAX_SPEED_KMH = 130;

  if (!Number.isFinite(distanceKm) ||
      !Number.isFinite(elapsedSeconds) ||
      distanceKm < 0 ||
      elapsedSeconds <= 0) {
    return false;
  }

  const speedKmh = distanceKm / (elapsedSeconds / 3600);

  return speedKmh <= MAX_SPEED_KMH;
}
/**
 * Controleert of de gerapporteerde GPS-nauwkeurigheid acceptabel is.
 * De maximale toegestane foutmarge bedraagt 30 meter.
 *
 * @param {number} accuracyMeters Geschatte horizontale foutmarge in meters.
 * @return {boolean} True als de nauwkeurigheid acceptabel is.
 */
function isAcceptableGpsAccuracy(accuracyMeters) {
  const MAX_ACCURACY_METERS = 30;

  return Number.isFinite(accuracyMeters) &&
      accuracyMeters >= 0 &&
      accuracyMeters <= MAX_ACCURACY_METERS;
}

/**
 * Valideert een GPS-verplaatsing voordat deze wordt meegerekend.
 * Controleert posities, nauwkeurigheid, tijd en snelheid.
 * Kleine GPS-verplaatsingen worden als ruis genegeerd.
 *
 * @param {Object} previous Vorige GPS-positie.
 * @param {Object} current Nieuwe GPS-positie.
 * @param {number} elapsedSeconds Verstreken tijd in seconden.
 * @return {Object} Validatieresultaat met valid, reason en distanceKm.
 */
function validateGpsMovement(previous, current, elapsedSeconds) {
  // Controleer of beide GPS-metingen aanwezig zijn.
  if (!previous || !current) {
    return {
      valid: false,
      reason: "missing-position",
      distanceKm: 0,
    };
  }

  // Controleer de nauwkeurigheid van beide metingen.
  if (
    !isAcceptableGpsAccuracy(previous.accuracy) ||
    !isAcceptableGpsAccuracy(current.accuracy)
  ) {
    return {
      valid: false,
      reason: "poor-accuracy",
      distanceKm: 0,
    };
  }

  // Bereken de afstand.
  let distanceKm;

  try {
    distanceKm = calculateDistanceKm(
        previous.lat,
        previous.lng,
        current.lat,
        current.lng,
    );
  } catch (_) {
    return {
      valid: false,
      reason: "invalid-coordinates",
      distanceKm: 0,
    };
  }
  // Een GPS-meting moet een geldig, positief tijdsverschil hebben.
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) {
    return {
      valid: false,
      reason: "invalid-elapsed-time",
      distanceKm: 0,
    };
  }
  // Voorkom dat GPS-posities na een lange onderbreking
  // als één gereden traject worden meegerekend.
  const MAX_GPS_INTERVAL_SECONDS = 120;

  if (elapsedSeconds > MAX_GPS_INTERVAL_SECONDS) {
    return {
      valid: false,
      reason: "gps-interval-too-long",
      distanceKm: 0,
    };
  }
  // Negeer kleine GPS-verplaatsingen door mogelijke meetruis.
  // Minder dan 5 meter telt niet mee als gereden afstand.
  const MIN_DISTANCE_KM = 0.005;

  if (distanceKm < MIN_DISTANCE_KM) {
    return {
      valid: true,
      reason: "gps-noise-ignored",
      distanceKm: 0,
    };
  }
  // Controleer de snelheid en het tijdsverschil.
  if (!isPlausibleMovement(distanceKm, elapsedSeconds)) {
    return {
      valid: false,
      reason: "implausible-movement",
      distanceKm: 0,
    };
  }

  return {
    valid: true,
    reason: "accepted",
    distanceKm,
  };
}
module.exports = {
  calculateDistanceKm,
  isPlausibleMovement,
  isAcceptableGpsAccuracy,
  validateGpsMovement,
};
