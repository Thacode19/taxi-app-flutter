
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

  async function createUser(name) {
    const response = await fetch(
      "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: `${name}-${suffix}@example.com`,
          password: "TestPassword123!",
          returnSecureToken: true,
        }),
      }
    );

    assert.equal(response.status, 200);
    return response.json();
  }

  const passenger = await createUser("passenger");
  const otherPassenger = await createUser("other-passenger");
  const driver = await createUser("driver");

  const driverRef = db.collection("users").doc(driver.localId);
  const rideRef = db.collection("rides").doc(`rating-test-${suffix}`);
  const unfinishedRef = db.collection("rides").doc(`unfinished-${suffix}`);

  await driverRef.set({
    role: "driver",
    verificationStatus: "approved",
    ratingSum: 0,
    ratingCount: 0,
  });

  await rideRef.set({
    passengerId: passenger.localId,
    driverId: driver.localId,
    status: "completed",
  });

  await unfinishedRef.set({
    passengerId: passenger.localId,
    driverId: driver.localId,
    status: "started",
  });

  async function rate(token, rideId, stars, comment = "") {
    const response = await fetch(
      "http://127.0.0.1:3000/api/rides/rating",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ rideId, stars, comment }),
      }
    );

    return {
      status: response.status,
      body: await response.json(),
    };
  }

  // Andere passagier mag de rit niet beoordelen.
  const unauthorized = await rate(
    otherPassenger.idToken,
    rideRef.id,
    5
  );
  assert.equal(unauthorized.status, 403);
  console.log("PASS: Onbevoegde passagier geweigerd.");

  // Een rit die niet is afgerond, mag niet beoordeeld worden.
  const unfinished = await rate(
    passenger.idToken,
    unfinishedRef.id,
    5
  );
  assert.equal(unfinished.status, 409);
  console.log("PASS: Niet-afgeronde rit geweigerd.");

  // Geldige beoordeling.
  const first = await rate(
    passenger.idToken,
    rideRef.id,
    5,
    "Prima chauffeur!"
  );
  assert.equal(first.status, 200, JSON.stringify(first.body));

  const savedRide = (await rideRef.get()).data();
  const savedDriver = (await driverRef.get()).data();

  assert.equal(savedRide.rating, 5);
  assert.equal(savedRide.comment, "Prima chauffeur!");
  assert.equal(savedDriver.ratingSum, 5);
  assert.equal(savedDriver.ratingCount, 1);

  console.log("PASS: Beoordeling correct opgeslagen.");
  console.log("PASS: Chauffeurstatistieken bijgewerkt.");

  // Een tweede beoordeling mag niet worden opgeslagen.
  const duplicate = await rate(
    passenger.idToken,
    rideRef.id,
    1
  );
  assert.equal(duplicate.status, 409);

  const driverAfter = (await driverRef.get()).data();
  assert.equal(driverAfter.ratingSum, 5);
  assert.equal(driverAfter.ratingCount, 1);

  console.log("PASS: Dubbele beoordeling geweigerd.");
  console.log("PASS: Chauffeurstatistieken niet dubbel verhoogd.");

  console.log("\nZIZZR RATING TESTS: 6/6 PASSED");
}

main().catch((error) => {
  console.error("TEST FAILED:", error);
  process.exitCode = 1;
});
