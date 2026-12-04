"use strict";

const LEGACY_PRICING = Object.freeze({
  version: 1,
  tariff: "legacy",
  baseFare: 3,
  perKm: 20,
  minimumFare: 50,
  freeWaitMinutes: 2,
  perMinuteWaitRate: 5,
});

const DAY_PRICING = Object.freeze({
  version: 2,
  tariff: "day",
  baseFare: 15,
  perKm: 22,
  minimumFare: 40,
  freeWaitMinutes: 3,
  perMinuteWaitRate: 5,
});

const NIGHT_PRICING = Object.freeze({
  version: 2,
  tariff: "night",
  baseFare: 20,
  perKm: 25,
  minimumFare: 50,
  freeWaitMinutes: 3,
  perMinuteWaitRate: 5,
});

function getCurrentPricing(date = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "America/Paramaribo",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(date)
  );

  return hour >= 6 && hour < 20
    ? DAY_PRICING
    : NIGHT_PRICING;
}

function getRidePricing(ride) {
  return ride.pricing ?? LEGACY_PRICING;
}

function roundMoney(amount) {
  return Math.round(
    (amount + Number.EPSILON) * 100
  ) / 100;
}

function calculateTripFare(
  distanceKm,
  pricing = LEGACY_PRICING
) {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    throw new Error("Ongeldige ritafstand");
  }

  return Math.max(
    pricing.minimumFare,
    pricing.baseFare + pricing.perKm * distanceKm
  );
}

function calculateWaitCost(
  waitSeconds,
  pricing = LEGACY_PRICING
) {
  if (!Number.isFinite(waitSeconds) || waitSeconds < 0) {
    throw new Error("Ongeldige wachttijd");
  }

  const chargeableMinutes = Math.max(
    0,
    waitSeconds / 60 - pricing.freeWaitMinutes
  );

  return chargeableMinutes * pricing.perMinuteWaitRate;
}

function calculateFinalFare(
  distanceKm,
  waitSeconds,
  pricing = LEGACY_PRICING
) {
  return roundMoney(
    calculateTripFare(distanceKm, pricing) +
    calculateWaitCost(waitSeconds, pricing)
  );
}

module.exports = {
  LEGACY_PRICING,
  DAY_PRICING,
  NIGHT_PRICING,
  getCurrentPricing,
  getRidePricing,
  calculateTripFare,
  calculateWaitCost,
  calculateFinalFare,
};