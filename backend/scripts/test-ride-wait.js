
"use strict";

const assert = require("node:assert/strict");
const { db } = require("../firebase");

async function main() {
  if (
    process.env.GCLOUD_PROJECT !== "demo-taxi-security" ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" ||
    process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8085"
  ) {
    throw new Error("STOP: Firebase Emulators niet correct ingesteld.");
  }

  const suffix = Date.now();

  const response = await fetch(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `zizzr-wait-${suffix}@example.com`,
        password: "TestPassword123!",
        returnSecureToken: true,
      }),
    }
  );

  assert.equal(response.status, 200);
  const user = await response.json();

  const driverRef = db.collection("users").doc(user.localId);
  const rideRef = db.collection("rides").doc(`wait-test-${suffix}`);

  await driverRef.set({
    role: "driver",
    verificationStatus: "approved",
    isActive: true,
    earnings: 0,
  });

  await rideRef.set({
    driverId: user.localId,
    passengerId: "test-passenger",
    status: "started",
    isWaiting: false,
    totalWaitSeconds: 0,
    liveDistanceKm: 5,
  });

  async function wait(action) {
    const res = await fetch("http://127.0.0.1:3000/api/rides/wait", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user.idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ rideId: rideRef.id, action }),
    });

    return { status: res.status, body: await res.json() };
  }

  const start = await wait("start");
  assert.equal(start.status, 200, JSON.stringify(start.body));
  assert.equal(start.body.isWaiting, true);
  console.log("PASS: Wachtklok gestart.");

  const duplicateStart = await wait("start");
  assert.equal(duplicateStart.status, 409);
  console.log("PASS: Dubbele start geweigerd.");

  // Simuleer 65 seconden wachttijd zonder echt te wachten.
  const { Timestamp } = require("firebase-admin/firestore");
  await rideRef.update({
    currentWaitStartedAt: Timestamp.fromMillis(Date.now() - 65000),
  });

  const stop = await wait("stop");
  assert.equal(stop.status, 200, JSON.stringify(stop.body));
  assert.equal(stop.body.isWaiting, false);
  assert.ok(stop.body.totalWaitSeconds >= 65);
  console.log("PASS: Wachttijd opgeslagen.");

  const duplicateStop = await wait("stop");
  assert.equal(duplicateStop.status, 409);
  console.log("PASS: Dubbele stop geweigerd.");

  const ride = (await rideRef.get()).data();

  assert.equal(ride.isWaiting, false);
  assert.ok(ride.totalWaitSeconds >= 65);
  assert.equal(ride.liveDistanceKm, 5);

  console.log("PASS: Afstand ongewijzigd.");
  console.log(`Totale wachttijd: ${ride.totalWaitSeconds} seconden`);
}

main().catch((error) => {
  console.error("TEST FAILED:", error);
  process.exitCode = 1;
});
