
"use strict";

const assert = require("node:assert/strict");

// Veiligheidscontrole voordat Firebase wordt geladen.
if (
  process.env.GCLOUD_PROJECT !== "demo-taxi-security" ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" ||
  process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8085"
) {
  throw new Error("STOP: Firebase Emulators niet correct ingesteld.");
}

const { db } = require("../firebase");
const { Timestamp } = require("firebase-admin/firestore");

const BASE_URL = "http://127.0.0.1:3000";
const suffix = Date.now();

let passed = 0;

function pass(message) {
  passed++;
  console.log(`PASS ${passed}: ${message}`);
}

async function createUser(label, role = "driver") {
  const response = await fetch(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `zizzr-${label}-${suffix}@example.com`,
        password: "TestPassword123!",
        returnSecureToken: true,
      }),
    }
  );

  assert.equal(response.status, 200);

  const user = await response.json();

  await db.collection("users").doc(user.localId).set({
    role,
    verificationStatus: "approved",
    isActive: true,
    isOnline: true,
    earnings: 0,
    ratingSum: 0,
    ratingCount: 0,
  });

  return user;
}

async function createRide(label, driver, passenger, data = {}) {
  const ref = db.collection("rides").doc(`${label}-${suffix}`);

  await ref.set({
    driverId: driver.localId,
    passengerId: passenger.localId,
    status: "accepted",
    isWaiting: false,
    currentWaitStartedAt: null,
    totalWaitSeconds: 0,
    liveDistanceKm: 0,
    ...data,
  });

  return ref;
}

async function post(path, user, body) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${user.idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

  return {
    status: response.status,
    body: await response.json(),
  };
}

async function cancel(user, rideRef, reason = "driver_cancelled") {
  return post("/api/rides/cancel", user, {
    rideId: rideRef.id,
    reason,
  });
}

async function main() {
  const health = await fetch(`${BASE_URL}/health`);

  assert.equal(health.status, 200);

  const healthData = await health.json();

  assert.equal(healthData.service, "zizzr-api");

  const driver = await createUser("cancel-driver");
  const otherDriver = await createUser("other-driver");
  const passenger = await createUser("cancel-passenger", "passenger");

  const driverRef = db.collection("users").doc(driver.localId);

  console.log("\n=== ZIZZR CANCELLATION SECURITY TESTS ===\n");

  // TEST 1: Normale annulering.
  const normalRide = await createRide(
    "normal-cancel",
    driver,
    passenger
  );

  const normal = await cancel(driver, normalRide);

  assert.equal(normal.status, 200, JSON.stringify(normal.body));

  const normalData = (await normalRide.get()).data();

  assert.equal(normalData.status, "cancelled");
  assert.equal(normalData.cancelledBy, driver.localId);
  assert.equal(normalData.cancelledByRole, "driver");
  assert.equal(normalData.cancellationReason, "driver_cancelled");
  assert.equal(normalData.cancellationFee, 0);
  assert.equal(normalData.accruedWaitCost, 0);
  assert.equal(normalData.isWaiting, false);
  assert.equal(normalData.currentWaitStartedAt, null);

  pass("Normale annulering door chauffeur.");

  // TEST 2: Dubbele annulering.
  const duplicate = await cancel(driver, normalRide);

  assert.equal(duplicate.status, 409);

  pass("Dubbele annulering geweigerd.");

  // TEST 3: Onbevoegde chauffeur.
  const protectedRide = await createRide(
    "protected-cancel",
    driver,
    passenger
  );

  const unauthorized = await cancel(otherDriver, protectedRide);

  assert.equal(unauthorized.status, 403);
  assert.equal((await protectedRide.get()).data().status, "accepted");

  pass("Onbevoegde chauffeur geweigerd.");

  // TEST 4: Passagier gebruikt chauffeurendpoint.
  const passengerAttempt = await cancel(passenger, protectedRide);

  assert.equal(passengerAttempt.status, 403);

  pass("Passagier kan chauffeurendpoint niet misbruiken.");

  // TEST 5: No-show voordat chauffeur is gearriveerd.
  const notArrived = await cancel(
    driver,
    protectedRide,
    "passenger_no_show"
  );

  assert.equal(notArrived.status, 409);

  pass("No-show vóór aankomst geweigerd.");

  // TEST 6: No-show vóór 10 minuten.
  const noShowRide = await createRide(
    "no-show",
    driver,
    passenger,
    {
      status: "arrived",
      isWaiting: true,
      currentWaitStartedAt: Timestamp.fromMillis(
        Date.now() - 300000
      ),
    }
  );

  const tooEarly = await cancel(
    driver,
    noShowRide,
    "passenger_no_show"
  );

  assert.equal(tooEarly.status, 409);

  const earlyData = (await noShowRide.get()).data();

  assert.equal(earlyData.status, "arrived");
  assert.equal(earlyData.isWaiting, true);

  pass("No-show na 5 minuten geweigerd.");

  // TEST 7: No-show na 11 minuten.
  // Alleen in de emulator simuleren we de verstreken tijd.
  await noShowRide.update({
    currentWaitStartedAt: Timestamp.fromMillis(
      Date.now() - 660000
    ),
  });

  const validNoShow = await cancel(
    driver,
    noShowRide,
    "passenger_no_show"
  );

  assert.equal(
    validNoShow.status,
    200,
    JSON.stringify(validNoShow.body)
  );

  const noShowData = (await noShowRide.get()).data();

  assert.equal(noShowData.status, "cancelled");
  assert.equal(noShowData.cancellationReason, "passenger_no_show");
  assert.equal(noShowData.isWaiting, false);
  assert.equal(noShowData.currentWaitStartedAt, null);
  assert.equal(noShowData.cancellationFee, 0);
  assert.ok(noShowData.totalWaitSeconds >= 660);

  const expectedWaitCost =
    Math.round(
      Math.max(0, noShowData.totalWaitSeconds - 120) / 60 * 5 * 100
    ) / 100;

  assert.equal(noShowData.accruedWaitCost, expectedWaitCost);

  pass("No-show na 11 minuten toegestaan.");
  console.log(`  Opgebouwd wachtgeld: SRD ${expectedWaitCost}`);

  // TEST 8: Gestarte rit mag niet normaal worden geannuleerd.
  const startedRide = await createRide(
    "started-cancel",
    driver,
    passenger,
    {
      status: "started",
      liveDistanceKm: 5,
      totalWaitSeconds: 180,
    }
  );

  const startedCancel = await cancel(driver, startedRide);

  assert.equal(startedCancel.status, 409);
  assert.equal((await startedRide.get()).data().status, "started");

  pass("Annulering van gestarte rit geweigerd.");

  // TEST 9: Geen inkomsten door annuleringen.
  const driverBefore = (await driverRef.get()).data();

  assert.equal(driverBefore.earnings, 0);

  pass("Geen chauffeursinkomsten door annuleringen.");

  // TEST 10: Definitief wachtgeld bij ritafronding.
  const completed = await post(
    "/api/rides/complete",
    driver,
    { rideId: startedRide.id }
  );

  assert.equal(
    completed.status,
    200,
    JSON.stringify(completed.body)
  );

  const completedData = (await startedRide.get()).data();

  assert.equal(completedData.status, "completed");
  assert.equal(completedData.waitCost, 5);
  assert.equal(completedData.finalPrice, 108);
  assert.equal(completedData.isWaiting, false);

  pass("Definitief wachtgeld correct opgeslagen.");

  // TEST 11: Inkomsten bij succesvolle ritafronding.
  const driverAfter = (await driverRef.get()).data();

  assert.equal(driverAfter.earnings, 108);

  pass("Chauffeursinkomsten correct na ritafronding.");

  // TEST 12: Dubbele ritafronding.
  const duplicateComplete = await post(
    "/api/rides/complete",
    driver,
    { rideId: startedRide.id }
  );

  assert.equal(duplicateComplete.status, 409);
  assert.equal((await driverRef.get()).data().earnings, 108);

  pass("Dubbele ritafronding en dubbele inkomsten geblokkeerd.");

  console.log(`\nSUCCESS: ${passed}/12 tests geslaagd.`);
}

main().catch((error) => {
  console.error("\nTEST FAILED:", error);
  process.exitCode = 1;
});
