"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

// Tests mogen uitsluitend op de lokale Firebase-emulators draaien.
const env = process.env;

const safe =
  env.GCLOUD_PROJECT === "demo-taxi-security" &&
  env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:8085" &&
  env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:9099" &&
  JSON.parse(env.FIREBASE_CONFIG || "{}").projectId ===
    "demo-taxi-security";

if (!safe) {
  throw new Error(
      "STOP: completeRide-tests mogen uitsluitend lokaal draaien.",
  );
}

const {completeRide} = require("./index");

test("completeRide weigert een aanvraag zonder authenticatie", async () => {
  await assert.rejects(
      completeRide.run({
        data: {
          rideId: "complete-test-ride-001",
        },
      }),
      (error) => error.code === "unauthenticated",
  );
});

test("completeRide rondt rit af met correcte prijs en inkomsten", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const driverId = "complete-test-driver-001";
  const rideId = "complete-test-ride-001";

  const driverRef = db.collection("users").doc(driverId);
  const rideRef = db.collection("rides").doc(rideId);

  // Alleen onze eigen lokale testdocumenten voorbereiden.
  await driverRef.set({
    role: "driver",
    verificationStatus: "approved",
    earnings: 0,
  });

  await rideRef.set({
    driverId,
    passengerId: "complete-test-passenger-001",
    status: "started",
    isWaiting: false,
    liveDistanceKm: 5,
    totalWaitSeconds: 360,
  });

  const result = await completeRide.run({
    data: {rideId},
    auth: {uid: driverId},
  });

  assert.equal(result.success, true);
  assert.equal(result.finalPrice, 123);

  const ride = (await rideRef.get()).data();
  const driver = (await driverRef.get()).data();

  assert.equal(ride.status, "completed");
  assert.equal(ride.finalPrice, 123);
  assert.equal(driver.earnings, 123);
});

test("completeRide voorkomt dubbele ritafronding", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const driverId = "complete-test-driver-001";
  const rideId = "complete-test-ride-001";

  const driverRef = db.collection("users").doc(driverId);
  const rideRef = db.collection("rides").doc(rideId);

  // De vorige test heeft deze rit al afgerond.
  const beforeRide = (await rideRef.get()).data();
  const beforeDriver = (await driverRef.get()).data();

  assert.equal(beforeRide.status, "completed");
  assert.equal(beforeDriver.earnings, 123);

  // Probeer dezelfde rit opnieuw af te ronden.
  await assert.rejects(
      completeRide.run({
        data: {rideId},
        auth: {uid: driverId},
      }),
      (error) => error.code === "failed-precondition",
  );

  const afterRide = (await rideRef.get()).data();
  const afterDriver = (await driverRef.get()).data();

  // De rit en inkomsten mogen niet opnieuw veranderen.
  assert.equal(afterRide.status, "completed");
  assert.equal(afterRide.finalPrice, 123);
  assert.equal(afterDriver.earnings, 123);
});
test("completeRide: ontbrekende afstand telt als nul km", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const driverId = "complete-test-driver-missing-distance-001";
  const rideId = "complete-test-missing-distance-001";

  const driverRef = db.collection("users").doc(driverId);
  const rideRef = db.collection("rides").doc(rideId);

  await driverRef.set({
    role: "driver",
    verificationStatus: "approved",
    earnings: 0,
  });

  await rideRef.set({
    driverId,
    passengerId: "complete-test-passenger-001",
    status: "started",
    isWaiting: false,
    distanceKm: 2.2719, // Geschatte afstand, niet gebruiken.
    totalWaitSeconds: 315,
    // liveDistanceKm ontbreekt bewust.
  });

  const before = (await rideRef.get()).data();
  assert.equal(before.liveDistanceKm, undefined);

  const result = await completeRide.run({
    data: {rideId},
    auth: {uid: driverId},
  });

  assert.equal(result.success, true);

  const ride = (await rideRef.get()).data();
  const driver = (await driverRef.get()).data();

  assert.equal(ride.status, "completed");
  assert.equal(ride.finalPrice, result.finalPrice);
  assert.equal(driver.earnings, result.finalPrice);
});
test("completeRide: ontbrekende wachttijd telt als nul", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const driverId = "complete-test-driver-no-wait-001";
  const rideId = "complete-test-ride-no-wait-001";

  const driverRef = db.collection("users").doc(driverId);
  const rideRef = db.collection("rides").doc(rideId);

  await driverRef.set({
    role: "driver",
    verificationStatus: "approved",
    earnings: 0,
  });

  await rideRef.set({
    driverId,
    passengerId: "complete-test-passenger-001",
    status: "started",
    isWaiting: false,
    liveDistanceKm: 0.3346926231878358,
    // totalWaitSeconds ontbreekt bewust.
  });

  const result = await completeRide.run({
    data: {rideId},
    auth: {uid: driverId},
  });

  assert.equal(result.success, true);

  const ride = (await rideRef.get()).data();
  const driver = (await driverRef.get()).data();

  assert.equal(ride.status, "completed");
  assert.equal(ride.finalPrice, result.finalPrice);
  assert.equal(driver.earnings, result.finalPrice);
});
