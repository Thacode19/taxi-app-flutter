
"use strict";

const assert = require("node:assert/strict");
const { db, auth } = require("../firebase");
const { calculateFinalFare } = require("../fare_calculator");

async function main() {
  if (
    process.env.GCLOUD_PROJECT !== "demo-taxi-security" ||
    process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8085" ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099"
  ) {
    throw new Error("STOP: Firebase Emulators zijn niet correct ingesteld.");
  }

  const suffix = Date.now();
  const email = `zizzr-test-${suffix}@example.com`;
  const password = "TestPassword123!";

  // Maak een testchauffeur aan in de Auth Emulator.
  const signUpResponse = await fetch(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        password,
        returnSecureToken: true,
      }),
    }
  );

  if (!signUpResponse.ok) {
    throw new Error(`Auth Emulator: HTTP ${signUpResponse.status}`);
  }

  const user = await signUpResponse.json();
  const driverId = user.localId;
  const token = user.idToken;
  const rideId = `zizzr-test-ride-${suffix}`;

  const driverRef = db.collection("users").doc(driverId);
  const rideRef = db.collection("rides").doc(rideId);

  await driverRef.set({
    role: "driver",
    verificationStatus: "approved",
    isActive: true,
    earnings: 0,
  });

  await rideRef.set({
    driverId,
    passengerId: "test-passenger",
    status: "started",
    liveDistanceKm: 5,
    totalWaitSeconds: 180,
    isWaiting: false,
  });

  const expectedFare = calculateFinalFare(5, 180);

  async function completeRide() {
    const response = await fetch(
      "http://127.0.0.1:3000/api/rides/complete",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ rideId }),
      }
    );

    return {
      status: response.status,
      body: await response.json(),
    };
  }

  // Eerste afronding moet slagen.
  const first = await completeRide();
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.finalPrice, expectedFare);

  // Tweede afronding moet worden geweigerd.
  const second = await completeRide();
  assert.equal(second.status, 409);

  const ride = (await rideRef.get()).data();
  const driver = (await driverRef.get()).data();

  assert.equal(ride.status, "completed");
  assert.equal(ride.finalPrice, expectedFare);
  assert.equal(driver.earnings, expectedFare);

  console.log("PASS: Rit succesvol afgerond.");
  console.log("PASS: Definitieve ritprijs correct.");
  console.log("PASS: Dubbele afronding geweigerd.");
  console.log("PASS: Chauffeursinkomsten slechts eenmaal verhoogd.");
  console.log(`Definitieve ritprijs: SRD ${expectedFare}`);
}

main()
  .catch((error) => {
    console.error("TEST FAILED:", error);
    process.exitCode = 1;
  });
