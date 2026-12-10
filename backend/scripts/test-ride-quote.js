"use strict";

const assert = require("node:assert/strict");

if (
  process.env.NODE_ENV !== "development" ||
  process.env.GCLOUD_PROJECT !== "demo-taxi-security" ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" ||
  process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8085"
) {
  throw new Error("STOP: Firebase emulators required.");
}

const { auth, db } = require("../firebase");
const {
  DAY_PRICING,
  NIGHT_PRICING,
  calculateTripFare,
} = require("../fare_calculator");

const API = "http://127.0.0.1:3000/api/rides/create";

let uid;
let token;
let passed = 0;

function pass(message) {
  passed++;
  console.log(`PASS ${passed}: ${message}`);
}

async function post(data) {
  const response = await fetch(API, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(20000),
  });

  return {
    status: response.status,
    body: await response.json(),
  };
}

async function getRides() {
  return db.collection("rides")
    .where("passengerId", "==", uid)
    .get();
}

async function assertNoRide() {
  const rides = await getRides();
  assert.equal(rides.size, 0);

  const user = await db.collection("users").doc(uid).get();
  assert.equal(user.data().activeRideId, null);
}

async function main() {
  console.log("\n=== ZIZZR RIDE QUOTE TESTS ===\n");

  const email = `quote-${Date.now()}@example.com`;

  const signup = await fetch(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email,
        password: "TestPassword123!",
        returnSecureToken: true,
      }),
    }
  );

  const account = await signup.json();

  assert.equal(signup.status, 200);

  uid = account.localId;
  token = account.idToken;

  await db.collection("users").doc(uid).set({
    name: "Quote Test Passenger",
    phone: "0000000",
    email,
    role: "passenger",
    activeRideId: null,
    createdAt: new Date(),
  });

  const route = {
    pickup: {
      latitude: 5.8520,
      longitude: -55.1730,
    },
    destination: {
      latitude: 5.8240,
      longitude: -55.1640,
    },
  };

  // Test 1: Request a quote.
  const quote = await post({
    ...route,
    quoteOnly: true,
  });

  assert.equal(quote.status, 200);
  assert.equal(quote.body.success, true);
  assert.equal(quote.body.quoteOnly, true);
  assert.equal(quote.body.rideId, undefined);
  assert.ok(quote.body.price > 0);
  assert.ok(quote.body.distanceKm > 0);

  pass("Prijsopgave correct ontvangen.");

  // Test 2: A quote must not create a ride.
  await assertNoRide();

  pass("Prijsopgave maakt geen rit aan.");

  const pricing = quote.body.pricing;
  const price = quote.body.price;

  // Test 3: Server uses canonical pricing.
  const canonical =
    pricing.tariff === "day"
      ? DAY_PRICING
      : NIGHT_PRICING;

  assert.deepEqual(pricing, canonical);

  const expectedPrice =
    Math.round(
      calculateTripFare(
        quote.body.distanceKm,
        canonical
      ) * 100
    ) / 100;

  assert.equal(price, expectedPrice);

  pass("Server gebruikt het juiste tarief.");

  // Test 4: Reject manipulated price.
  const wrongPrice = await post({
    ...route,
    expectedPricing: pricing.tariff,
    expectedPrice: 1,
  });

  assert.equal(wrongPrice.status, 409);
  await assertNoRide();

  pass("Gemanipuleerde prijs geweigerd.");

  // Test 5: Reject incorrect tariff.
  const wrongTariff = await post({
    ...route,
    expectedPricing: "invalid-tariff",
    expectedPrice: price,
  });

  assert.equal(wrongTariff.status, 409);
  await assertNoRide();

  pass("Ongeldig tarief geweigerd.");

  // Test 6: Reject incomplete confirmation.
  const missingPrice = await post({
    ...route,
    expectedPricing: pricing.tariff,
  });

  assert.equal(missingPrice.status, 409);
  await assertNoRide();

  pass("Bevestiging zonder prijs geweigerd.");

  // Test 7: Reject incomplete confirmation.
  const missingTariff = await post({
    ...route,
    expectedPrice: price,
  });

  assert.equal(missingTariff.status, 409);
  await assertNoRide();

  pass("Bevestiging zonder tarief geweigerd.");
// Reject orders without any price confirmation.
const missingConfirmation = await post({
  ...route,
});

assert.equal(missingConfirmation.status, 409);

await assertNoRide();

pass("Bestelling zonder prijsbevestiging geweigerd.");
  // Test 8: Ignore client-controlled pricing.
  const fakePricing = await post({
    ...route,
    quoteOnly: true,
    price: 1,
    distanceKm: 0.01,
    pricing: {
      tariff: "day",
      baseFare: 0,
      perKm: 0,
      minimumFare: 1,
      freeWaitMinutes: 999,
      perMinuteWaitRate: 0,
    },
  });

  assert.equal(fakePricing.status, 200);

  const actualPricing =
    fakePricing.body.pricing.tariff === "day"
      ? DAY_PRICING
      : NIGHT_PRICING;

  assert.deepEqual(
    fakePricing.body.pricing,
    actualPricing
  );

  assert.ok(fakePricing.body.price > 1);
  assert.ok(fakePricing.body.distanceKm > 0.01);

  await assertNoRide();

  pass("Client kan tariefstructuur niet manipuleren.");

  // Test 9: Confirm a fresh quote.
  const freshQuote = await post({
    ...route,
    quoteOnly: true,
  });

  assert.equal(freshQuote.status, 200);

  const confirmed = await post({
    ...route,
    expectedPricing: freshQuote.body.pricing.tariff,
    expectedPrice: freshQuote.body.price,
  });

  assert.equal(confirmed.status, 201);
  assert.equal(confirmed.body.success, true);
  assert.ok(confirmed.body.rideId);

  pass("Correcte prijsbevestiging maakt rit aan.");

  // Test 10: Verify stored pricing snapshot.
  const rideId = confirmed.body.rideId;

  const ride = await db.collection("rides")
    .doc(rideId)
    .get();

  assert.equal(ride.data().price, freshQuote.body.price);

  assert.deepEqual(
    ride.data().pricing,
    freshQuote.body.pricing
  );

  assert.equal(ride.data().status, "searching");

  pass("Bevestigd tarief correct opgeslagen.");

  // Test 11: Verify active ride reference.
  const user = await db.collection("users").doc(uid).get();

  assert.equal(user.data().activeRideId, rideId);

  pass("ActiveRideId correct opgeslagen.");

  // Test 12: Prevent duplicate ride.
  const duplicate = await post({
    ...route,
    quoteOnly: true,
  });

  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.existing, true);
  assert.equal(duplicate.body.rideId, rideId);

  const rides = await getRides();
  assert.equal(rides.size, 1);

  pass("Bestaande rit voorkomt dubbele bestelling.");

  console.log(`\nSUCCESS: ${passed}/13 tests geslaagd.`);
}

async function cleanup() {
  if (!uid) return;

  const rides = await getRides();

  for (const ride of rides.docs) {
    await ride.ref.delete();
  }

  await db.collection("users").doc(uid).delete();
  await auth.deleteUser(uid);

  console.log("Testgegevens opgeruimd.");
}

(async () => {
  try {
    await main();
  } catch (error) {
    console.error("FAILED:", error);
    process.exitCode = 1;
  } finally {
    await cleanup();
  }
})();