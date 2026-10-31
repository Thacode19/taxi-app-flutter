
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  calculateTripFare,
  calculateWaitCost,
  calculateFinalFare,
} = require("./fare_calculator");

// Test 1: Minimumritprijs.
test("Minimumritprijs is SRD 50", () => {
  assert.equal(calculateTripFare(1), 50);
});

// Test 2: Ritprijs bij 5 kilometer.
test("Rit van 5 km kost SRD 103", () => {
  assert.equal(calculateTripFare(5), 103);
});

// Test 3: Eerste 2 minuten wachten zijn gratis.
test("Twee minuten wachten is gratis", () => {
  assert.equal(calculateWaitCost(120), 0);
});

// Test 4: Zes minuten wachten kost SRD 20.
test("Zes minuten wachten kost SRD 20", () => {
  assert.equal(calculateWaitCost(360), 20);
});

// Test 5: Totale ritprijs.
test("5 km en 6 minuten wachten kost SRD 123", () => {
  assert.equal(calculateFinalFare(5, 360), 123);
});

// Test 6: Negatieve afstand weigeren.
test("Negatieve afstand wordt geweigerd", () => {
  assert.throws(() => calculateTripFare(-1));
});

// Test 7: Negatieve wachttijd weigeren.
test("Negatieve wachttijd wordt geweigerd", () => {
  assert.throws(() => calculateWaitCost(-60));
});

// Test 8: Ongeldige getallen weigeren.
test("NaN wordt geweigerd", () => {
  assert.throws(() => calculateFinalFare(NaN, 120));
});
