
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

// Veiligheidscontrole: uitsluitend lokale Firebase-emulators.
const env = process.env;

const safe =
  env.GCLOUD_PROJECT === "demo-taxi-security" &&
  env.FIRESTORE_EMULATOR_HOST === "127.0.0.1:8085" &&
  env.FIREBASE_AUTH_EMULATOR_HOST === "127.0.0.1:9099" &&
  JSON.parse(env.FIREBASE_CONFIG || "{}").projectId ===
    "demo-taxi-security";

if (!safe) {
  throw new Error(
      "STOP: Firebase-tests mogen uitsluitend op demo-taxi-security draaien.",
  );
}


const {updateRideLocation} = require("./index");

test("GPS-update zonder authenticatie wordt geweigerd", async () => {
  await assert.rejects(
      updateRideLocation.run({
        data: {
          rideId: "gps-test-started-001",
          latitude: 5.82,
          longitude: -55.20,
          accuracy: 10,
        },
      }),
      (error) => error.code === "unauthenticated",
  );
});


test("accepted: locatie bijwerken zonder kilometers", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const rideRef = db.collection("rides").doc("gps-test-accepted-001");

  // Controleer de uitgangssituatie.
  const before = await rideRef.get();

  assert.equal(before.exists, true);
  assert.equal(before.data().status, "accepted");
  assert.equal(before.data().driverId, "gps-test-driver-001");
  assert.equal(before.data().liveDistanceKm, 0);

  // Roep de echte Firebase v2-handler aan.
  await updateRideLocation.run({
    data: {
      rideId: "gps-test-accepted-001",
      latitude: 5.82,
      longitude: -55.20,
      accuracy: 10,
    },
    auth: {
      uid: "gps-test-driver-001",
    },
  });

  // Controleer het resultaat in Firestore.
  const after = await rideRef.get();
  const ride = after.data();

  assert.deepEqual(ride.driverLocation, {
    lat: 5.82,
    lng: -55.20,
  });

  assert.equal(ride.liveDistanceKm, 0);
  assert.equal(ride.lastGpsPoint, undefined);
});

test("arrived: locatie bijwerken zonder kilometers", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const rideRef = db.collection("rides").doc("gps-test-arrived-001");

  // Controleer de beginsituatie.
  const before = await rideRef.get();

  assert.equal(before.exists, true);
  assert.equal(before.data().status, "arrived");
  assert.equal(before.data().driverId, "gps-test-driver-001");
  assert.equal(before.data().liveDistanceKm, 0);

  // Simuleer een GPS-update van de toegewezen chauffeur.
  const result = await updateRideLocation.run({
    data: {
      rideId: "gps-test-arrived-001",
      latitude: 5.83,
      longitude: -55.21,
      accuracy: 10,
    },
    auth: {
      uid: "gps-test-driver-001",
    },
  });

  // Controleer het resultaat.
  assert.equal(result.success, true);
  assert.equal(result.distanceKm, 0);

  // Controleer wat werkelijk in Firestore staat.
  const after = await rideRef.get();
  const ride = after.data();

  assert.deepEqual(ride.driverLocation, {
    lat: 5.83,
    lng: -55.21,
  });

  // Geen kilometers toevoegen vóór de ritstart.
  assert.equal(ride.liveDistanceKm, 0);

  // Geen GPS-meetpunt voor betaalde afstand aanmaken.
  assert.equal(ride.lastGpsPoint, undefined);
});


// GPS_TEST_SETUP_V1
// Maak uitsluitend onze eigen lokale GPS-testrit opnieuw klaar.
test.before(async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const driver = await db.collection("users")
      .doc("gps-test-driver-001")
      .get();

  assert.equal(driver.exists, true);
  assert.equal(driver.data().role, "driver");
  assert.equal(driver.data().verificationStatus, "approved");

  await db.collection("rides")
      .doc("gps-test-started-001")
      .set({
        driverId: "gps-test-driver-001",
        passengerId: "gps-test-passenger-001",
        status: "started",
        isWaiting: false,
        liveDistanceKm: 0,
        totalWaitSeconds: 0,
      });
});

test("started: eerste GPS-punt registreert geen kilometers", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const rideRef = db.collection("rides").doc("gps-test-started-001");

  // Controleer de beginsituatie.
  const before = await rideRef.get();

  assert.equal(before.exists, true);
  assert.equal(before.data().status, "started");
  assert.equal(before.data().liveDistanceKm, 0);
  assert.equal(before.data().lastGpsPoint, undefined);

  // Eerste GPS-meting van de chauffeur.
  const result = await updateRideLocation.run({
    data: {
      rideId: "gps-test-started-001",
      latitude: 5.82,
      longitude: -55.20,
      accuracy: 10,
    },
    auth: {
      uid: "gps-test-driver-001",
    },
  });

  assert.equal(result.success, true);
  assert.equal(result.distanceKm, 0);

  // Controleer de opgeslagen gegevens.
  const after = await rideRef.get();
  const ride = after.data();

  assert.deepEqual(ride.driverLocation, {
    lat: 5.82,
    lng: -55.20,
  });

  assert.equal(ride.liveDistanceKm, 0);

  // Het eerste GPS-punt moet opgeslagen zijn.
  assert.ok(ride.lastGpsPoint);
  assert.equal(ride.lastGpsPoint.latitude, 5.82);
  assert.equal(ride.lastGpsPoint.longitude, -55.20);
  assert.equal(ride.lastGpsPoint.accuracy, 10);
  assert.ok(ride.lastGpsPoint.recordedAt);
});

test("started: tweede GPS-punt verhoogt de ritafstand", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const rideRef = db.collection("rides").doc("gps-test-started-001");

  // Controleer of het eerste GPS-punt aanwezig is.
  const before = await rideRef.get();

  assert.equal(before.exists, true);
  assert.equal(before.data().status, "started");
  assert.ok(before.data().lastGpsPoint);

  const previousDistance = before.data().liveDistanceKm ?? 0;
  // Simuleer dat het vorige GPS-punt 10 seconden geleden is gemeten.
  // Dit verandert uitsluitend de lokale testrit.
  const {Timestamp} = require("firebase-admin/firestore");

  await rideRef.update({
    "lastGpsPoint.recordedAt": Timestamp.fromMillis(
        Date.now() - 10000,
    ),
  });

  // Simuleer een verplaatsing van ongeveer 100 meter noordwaarts.
  const result = await updateRideLocation.run({
    data: {
      rideId: "gps-test-started-001",
      latitude: 5.8209,
      longitude: -55.20,
      accuracy: 10,
    },
    auth: {
      uid: "gps-test-driver-001",
    },
  });

  assert.equal(result.success, true);

  // Controleer de nieuwe opgeslagen gegevens.
  const after = await rideRef.get();
  const ride = after.data();

  assert.ok(ride.liveDistanceKm > previousDistance);
  assert.ok(ride.liveDistanceKm > 0.09);
  assert.ok(ride.liveDistanceKm < 0.11);

  assert.deepEqual(ride.driverLocation, {
    lat: 5.8209,
    lng: -55.20,
  });

  assert.equal(ride.lastGpsPoint.latitude, 5.8209);
  assert.equal(ride.lastGpsPoint.longitude, -55.20);
});

test("waiting: live GPS zonder extra kilometers", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const rideRef = db.collection("rides")
      .doc("gps-test-waiting-001");

  // Maak een schone lokale testrit.
  await rideRef.set({
    driverId: "gps-test-driver-001",
    passengerId: "gps-test-passenger-001",
    status: "started",
    isWaiting: true,
    liveDistanceKm: 2.5,
    totalWaitSeconds: 60,
  });

  const before = await rideRef.get();

  assert.equal(before.data().isWaiting, true);
  assert.equal(before.data().liveDistanceKm, 2.5);
  assert.equal(before.data().lastGpsPoint, undefined);

  // Chauffeur stuurt GPS terwijl de wachttijd loopt.
  const result = await updateRideLocation.run({
    data: {
      rideId: "gps-test-waiting-001",
      latitude: 5.825,
      longitude: -55.205,
      accuracy: 10,
    },
    auth: {
      uid: "gps-test-driver-001",
    },
  });

  assert.equal(result.success, true);
  assert.equal(result.segmentDistanceKm, 0);
  assert.equal(result.distanceKm, 2.5);

  const after = await rideRef.get();
  const ride = after.data();

  // Live positie moet bijgewerkt zijn.
  assert.deepEqual(ride.driverLocation, {
    lat: 5.825,
    lng: -55.205,
  });

  // Geen extra kilometers tijdens wachttijd.
  assert.equal(ride.liveDistanceKm, 2.5);

  // Geen nieuw GPS-meetpunt voor afstandsberekening.
  assert.equal(ride.lastGpsPoint, undefined);

  // Wachttijd blijft onaangetast.
  assert.equal(ride.totalWaitSeconds, 60);
});

test("started: ontbrekende afstand begint op nul", async () => {
  const {getFirestore} = require("firebase-admin/firestore");
  const db = getFirestore();

  const rideRef = db.collection("rides")
      .doc("gps-test-missing-distance-001");

  // Simuleer een echte rit die door Flutter is aangemaakt.
  // liveDistanceKm ontbreekt bewust.
  await rideRef.set({
    driverId: "gps-test-driver-001",
    passengerId: "gps-test-passenger-001",
    status: "started",
    isWaiting: false,
    totalWaitSeconds: 0,
  });

  const before = await rideRef.get();
  assert.equal(before.data().liveDistanceKm, undefined);

  const result = await updateRideLocation.run({
    data: {
      rideId: "gps-test-missing-distance-001",
      latitude: 5.82,
      longitude: -55.20,
      accuracy: 10,
    },
    auth: {
      uid: "gps-test-driver-001",
    },
  });

  assert.equal(result.success, true);
  assert.equal(result.distanceKm, 0);

  const after = await rideRef.get();

  // De backend moet de beginwaarde daadwerkelijk opslaan.
  assert.equal(after.data().liveDistanceKm, 0);
  assert.ok(after.data().lastGpsPoint);
});

test(
    "started: GPS-herstel na lange onderbreking behoudt kilometers",
    async () => {
      const {getFirestore, Timestamp} = require("firebase-admin/firestore");
      const db = getFirestore();

      const rideRef = db.collection("rides")
          .doc("gps-test-recovery-001");

      // Maak een aparte lokale testrit met 2,5 gereden kilometers.
      await rideRef.set({
        driverId: "gps-test-driver-001",
        passengerId: "gps-test-passenger-001",
        status: "started",
        isWaiting: false,
        liveDistanceKm: 2.5,
        totalWaitSeconds: 0,
        lastGpsPoint: {
          latitude: 5.82,
          longitude: -55.20,
          accuracy: 10,
          recordedAt: Timestamp.fromMillis(Date.now() - 600000),
        },
      });

      // Nieuwe GPS-meting na een onderbreking van 10 minuten.
      const result = await updateRideLocation.run({
        data: {
          rideId: "gps-test-recovery-001",
          latitude: 5.825,
          longitude: -55.205,
          accuracy: 10,
        },
        auth: {
          uid: "gps-test-driver-001",
        },
      });

      assert.equal(result.success, true);
      assert.equal(result.segmentDistanceKm, 0);
      assert.equal(result.distanceKm, 2.5);

      const after = await rideRef.get();
      const ride = after.data();

      // De bestaande kilometerstand blijft behouden.
      assert.equal(ride.liveDistanceKm, 2.5);

      // De nieuwe GPS-positie wordt het startpunt voor vervolgmetingen.
      assert.equal(ride.lastGpsPoint.latitude, 5.825);
      assert.equal(ride.lastGpsPoint.longitude, -55.205);

      assert.deepEqual(ride.driverLocation, {
        lat: 5.825,
        lng: -55.205,
      });

      assert.ok(
          ride.lastGpsPoint.recordedAt.toMillis() >
      Date.now() - 120000,
      );
      // Simuleer een nieuwe GPS-meting 10 seconden na het herstel.
      await rideRef.update({
        "lastGpsPoint.recordedAt": Timestamp.fromMillis(
            Date.now() - 10000,
        ),
      });

      const nextResult = await updateRideLocation.run({
        data: {
          rideId: "gps-test-recovery-001",
          latitude: 5.8259,
          longitude: -55.205,
          accuracy: 10,
        },
        auth: {
          uid: "gps-test-driver-001",
        },
      });

      // De chauffeur moet weer normaal kilometers kunnen registreren.
      assert.equal(nextResult.success, true);
      assert.ok(nextResult.segmentDistanceKm > 0.09);
      assert.ok(nextResult.segmentDistanceKm < 0.11);

      const finalSnapshot = await rideRef.get();
      const finalRide = finalSnapshot.data();

      // De oorspronkelijke 2,5 km blijft behouden,
      // met ongeveer 100 meter nieuwe gereden afstand.
      assert.ok(finalRide.liveDistanceKm > 2.59);
      assert.ok(finalRide.liveDistanceKm < 2.61);
    });
