"use strict";

const assert = require("node:assert/strict");

const {
  DAY_PRICING,
  NIGHT_PRICING,
  getCurrentPricing,
  getRidePricing,
  calculateTripFare,
  calculateWaitCost,
  calculateFinalFare,
} = require("../fare_calculator");

assert.equal(calculateTripFare(0, DAY_PRICING), 40);
assert.equal(calculateTripFare(1, DAY_PRICING), 40);
assert.equal(calculateTripFare(5, DAY_PRICING), 125);
assert.equal(calculateTripFare(10, DAY_PRICING), 235);

assert.equal(calculateTripFare(0, NIGHT_PRICING), 50);
assert.equal(calculateTripFare(1, NIGHT_PRICING), 50);
assert.equal(calculateTripFare(5, NIGHT_PRICING), 145);
assert.equal(calculateTripFare(10, NIGHT_PRICING), 270);

assert.equal(calculateWaitCost(180, DAY_PRICING), 0);
assert.equal(calculateWaitCost(210, DAY_PRICING), 2.5);
assert.equal(calculateWaitCost(300, DAY_PRICING), 10);
assert.equal(calculateWaitCost(300, NIGHT_PRICING), 10);

assert.equal(calculateFinalFare(5, 300, DAY_PRICING), 135);
assert.equal(calculateFinalFare(5, 300, NIGHT_PRICING), 155);

assert.equal(
  getCurrentPricing(new Date("2026-12-02T08:59:59Z")).tariff,
  "night"
);

assert.equal(
  getCurrentPricing(new Date("2026-12-02T09:00:00Z")).tariff,
  "day"
);

assert.equal(
  getCurrentPricing(new Date("2026-12-02T22:59:59Z")).tariff,
  "day"
);

assert.equal(
  getCurrentPricing(new Date("2026-12-02T23:00:00Z")).tariff,
  "night"
);

assert.equal(
  getCurrentPricing(new Date("2026-12-03T00:00:00Z")).tariff,
  "night"
);

assert.equal(
  calculateFinalFare(5, 180, getRidePricing({})),
  108
);

assert.equal(
  calculateFinalFare(
    5,
    300,
    getRidePricing({ pricing: DAY_PRICING })
  ),
  135
);

console.log("PASS: 21/21 pricing tests");
