"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

// Tests mogen uitsluitend op lokale Firebase-emulators draaien.
const env = process.env;

const safe =
  env.GCLOUD_PROJECT === "demo-taxi-security" &&
  env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:8085" &&
  env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:9099" &&
  JSON.parse(env.FIREBASE_CONFIG || "{}").projectId ===
    "demo-taxi-security";

if (!safe) {
  throw new Error(
      "STOP: rating-tests mogen uitsluitend lokaal draaien.",
  );
}

const {submitRideRating} = require("./index");

test("submitRideRating weigert gebruikers zonder authenticatie", async () => {
  await assert.rejects(
      submitRideRating.run({
        data: {
          rideId: "rating-test-ride-001",
          stars: 4,
          comment: "",
        },
      }),
      (error) => error.code === "unauthenticated",
  );
});

test("submitRideRating weigert een onbevoegde passagier", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const rideId = "rating-test-ride-001";
  const passengerId = "rating-test-passenger-001";
  const driverId = "rating-test-driver-001";

  const rideRef = db.collection("rides").doc(rideId);
  const driverRef = db.collection("users").doc(driverId);

  // Alleen fictieve documenten in de lokale emulator.
  await driverRef.set({
    role: "driver",
    verificationStatus: "approved",
    ratingSum: 0,
    ratingCount: 0,
  });

  await rideRef.set({
    passengerId,
    driverId,
    status: "completed",
  });

  await assert.rejects(
      submitRideRating.run({
        auth: {
          uid: "andere-gebruiker-001",
        },
        data: {
          rideId,
          stars: 4,
          comment: "Goede rit",
        },
      }),
      (error) => error.code === "permission-denied",
  );

  // Een onbevoegde poging mag niets wijzigen.
  const ride = (await rideRef.get()).data();
  const driver = (await driverRef.get()).data();

  assert.equal(ride.rating, undefined);
  assert.equal(driver.ratingSum, 0);
  assert.equal(driver.ratingCount, 0);
});

test("submitRideRating weigert een rit die niet voltooid is", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const rideId = "rating-test-incomplete-ride-001";
  const passengerId = "rating-test-passenger-002";
  const driverId = "rating-test-driver-002";

  const rideRef = db.collection("rides").doc(rideId);

  // Alleen een fictieve rit in de lokale Firestore Emulator.
  await rideRef.set({
    passengerId,
    driverId,
    status: "started",
  });

  await assert.rejects(
      submitRideRating.run({
        auth: {uid: passengerId},
        data: {
          rideId,
          stars: 5,
          comment: "Prima rit",
        },
      }),
      (error) => error.code === "failed-precondition",
  );

  // Een niet-voltooide rit mag geen beoordeling krijgen.
  const ride = (await rideRef.get()).data();

  assert.equal(ride.status, "started");
  assert.equal(ride.rating, undefined);
});

test("submitRideRating weigert ongeldige sterren", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const rideId = "rating-test-invalid-stars-001";
  const passengerId = "rating-test-passenger-003";
  const driverId = "rating-test-driver-003";

  const rideRef = db.collection("rides").doc(rideId);

  // Alleen fictieve gegevens in de lokale emulator.
  await rideRef.set({
    passengerId,
    driverId,
    status: "completed",
  });

  const invalidStars = [0, 6, -1, 2.5, "5", null];

  for (const stars of invalidStars) {
    await assert.rejects(
        submitRideRating.run({
          auth: {uid: passengerId},
          data: {
            rideId,
            stars,
            comment: "Testbeoordeling",
          },
        }),
        (error) => error.code === "invalid-argument",
        `Sterrenwaarde ${JSON.stringify(stars)} moet geweigerd worden`,
    );
  }

  // Ongeldige beoordelingen mogen niet opgeslagen worden.
  const ride = (await rideRef.get()).data();
  assert.equal(ride.rating, undefined);
});

test("submitRideRating weigert een rit die al beoordeeld is", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const rideId = "rating-test-already-rated-001";
  const passengerId = "rating-test-passenger-004";
  const driverId = "rating-test-driver-004";

  const rideRef = db.collection("rides").doc(rideId);

  // Alleen fictieve gegevens in de lokale emulator.
  await rideRef.set({
    passengerId,
    driverId,
    status: "completed",
    rating: 5,
    comment: "Prima chauffeur",
  });

  await assert.rejects(
      submitRideRating.run({
        auth: {uid: passengerId},
        data: {
          rideId,
          stars: 3,
          comment: "Nieuwe beoordeling",
        },
      }),
      (error) => error.code === "already-exists",
  );

  // De oorspronkelijke beoordeling mag niet veranderen.
  const ride = (await rideRef.get()).data();

  assert.equal(ride.rating, 5);
  assert.equal(ride.comment, "Prima chauffeur");
});

test("submitRideRating slaat rating en statistieken op", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const rideId = "rating-test-success-001";
  const passengerId = "rating-test-passenger-005";
  const driverId = "rating-test-driver-005";

  const rideRef = db.collection("rides").doc(rideId);
  const driverRef = db.collection("users").doc(driverId);

  // Uitsluitend fictieve documenten in de lokale emulator.
  await driverRef.set({
    role: "driver",
    verificationStatus: "approved",
    ratingSum: 8,
    ratingCount: 2,
  });

  await rideRef.set({
    passengerId,
    driverId,
    status: "completed",
  });

  const result = await submitRideRating.run({
    auth: {uid: passengerId},
    data: {
      rideId,
      stars: 5,
      comment: "Uitstekende chauffeur!",
    },
  });

  assert.equal(result.success, true);

  const ride = (await rideRef.get()).data();
  const driver = (await driverRef.get()).data();

  // De beoordeling moet opgeslagen zijn.
  assert.equal(ride.rating, 5);
  assert.equal(ride.comment, "Uitstekende chauffeur!");
  assert.ok(ride.ratedAt);

  // Bestaande statistieken moeten correct verhoogd worden.
  assert.equal(driver.ratingSum, 13);
  assert.equal(driver.ratingCount, 3);
});


test("submitRideRating voorkomt dubbele ratings", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const rideId = "rating-test-concurrent-001";
  const passengerId = "rating-test-passenger-006";
  const driverId = "rating-test-driver-006";

  const rideRef = db.collection("rides").doc(rideId);
  const driverRef = db.collection("users").doc(driverId);

  await driverRef.set({
    role: "driver",
    ratingSum: 0,
    ratingCount: 0,
  });

  await rideRef.set({
    passengerId,
    driverId,
    status: "completed",
  });

  const results = await Promise.allSettled([
    submitRideRating.run({
      auth: {uid: passengerId},
      data: {rideId, stars: 5, comment: "Prima rit"},
    }),
    submitRideRating.run({
      auth: {uid: passengerId},
      data: {rideId, stars: 5, comment: "Prima rit"},
    }),
  ]);

  const successful = results.filter(
      (result) => result.status === "fulfilled",
  );

  const rejected = results.filter(
      (result) => result.status === "rejected",
  );

  assert.equal(successful.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(rejected[0].reason.code, "already-exists");

  const ride = (await rideRef.get()).data();
  const driver = (await driverRef.get()).data();

  assert.equal(ride.rating, 5);
  assert.equal(driver.ratingSum, 5);
  assert.equal(driver.ratingCount, 1);
});


