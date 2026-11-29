
"use strict";

const BASE_FARE = 3.0;
const PER_KM = 20.0;
const MINIMUM_FARE = 50.0;

const FREE_WAIT_MINUTES = 2;
const WAIT_RATE_PER_MINUTE = 5.0;

/**
 * Berekent de ritprijs op basis van de afstand.
 * @param {number} distanceKm Afstand in kilometers.
 * @return {number} Ritprijs in SRD.
 */
function calculateTripFare(distanceKm) {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    throw new Error("Ongeldige ritafstand");
  }

  return Math.max(
      MINIMUM_FARE,
      BASE_FARE + PER_KM * distanceKm,
  );
}

/**
 * Berekent het wachtgeld na de gratis wachtperiode.
 * @param {number} waitSeconds Totale wachttijd in seconden.
 * @return {number} Wachtgeld in SRD.
 */
function calculateWaitCost(waitSeconds) {
  if (!Number.isFinite(waitSeconds) || waitSeconds < 0) {
    throw new Error("Ongeldige wachttijd");
  }

  const waitMinutes = waitSeconds / 60;
  const chargeableMinutes = Math.max(
      0,
      waitMinutes - FREE_WAIT_MINUTES,
  );

  return chargeableMinutes * WAIT_RATE_PER_MINUTE;
}

/**
 * Berekent de totale ritprijs inclusief wachtgeld.
 * @param {number} distanceKm Afstand in kilometers.
 * @param {number} waitSeconds Totale wachttijd in seconden.
 * @return {number} Totale ritprijs in SRD.
 */
function calculateFinalFare(distanceKm, waitSeconds) {
  const tripFare = calculateTripFare(distanceKm);
  const waitCost = calculateWaitCost(waitSeconds);

  return Math.round((tripFare + waitCost + Number.EPSILON) * 100) / 100;
}

module.exports = {
  calculateTripFare,
  calculateWaitCost,
  calculateFinalFare,
};
