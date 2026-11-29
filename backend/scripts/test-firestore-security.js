
"use strict";

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

if (
  process.env.GCLOUD_PROJECT !== "demo-taxi-security" ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" ||
  process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8085"
) {
  throw new Error("STOP: Firebase Emulators niet correct ingesteld.");
}

const { db, auth } = require("../firebase");

const suffix = randomUUID();

const FIRESTORE_URL =
  "http://127.0.0.1:8085/v1/projects/demo-taxi-security/databases/(default)/documents";

const createdUsers = [];
const createdDocuments = [];

let passed = 0;

function pass(message) {
  passed++;
  console.log(`PASS ${passed}: ${message}`);
}

async function createUser(label, role) {
  const response = await fetch(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: `${label}-${suffix}@example.com`,
        password: "TestPassword123!",
        returnSecureToken: true,
      }),
    }
  );

  assert.equal(response.status, 200);

  const user = await response.json();

  createdUsers.push(user.localId);

  const ref = db.collection("users").doc(user.localId);

  createdDocuments.push(ref);

  await ref.set({
    name: label,
    phone: "0000000",
    email: `${label}-${suffix}@example.com`,
    role,
    verificationStatus:
      role === "driver" ? "approved" : "pending",
    isActive: true,
    isOnline: false,
    earnings: 0,
    ratingSum: 0,
    ratingCount: 0,
    activeRideId: null,
  });

  return user;
}

function firestoreValue(value) {
  if (typeof value === "string") {
    return { stringValue: value };
  }

  if (typeof value === "boolean") {
    return { booleanValue: value };
  }

  if (Number.isInteger(value)) {
    return { integerValue: String(value) };
  }

  if (typeof value === "number") {
    return { doubleValue: value };
  }

  throw new Error("Niet-ondersteund testdatatype.");
}

async function patch(user, path, changes) {
  const url = new URL(`${FIRESTORE_URL}/${path}`);

  const fields = {};

  for (const [key, value] of Object.entries(changes)) {
    url.searchParams.append("updateMask.fieldPaths", key);
    fields[key] = firestoreValue(value);
  }

  const response = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${user.idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields }),
  });

  return {
    status: response.status,
    body: await response.json(),
  };
}

async function expectDenied(user, path, changes, message) {
  const result = await patch(user, path, changes);

  assert.equal(
    result.status,
    403,
    `${message}: ${JSON.stringify(result.body)}`
  );

  assert.equal(
    result.body.error?.status,
    "PERMISSION_DENIED"
  );

  pass(message);
}

async function main() {
  try {
    const driver = await createUser("rules-driver", "driver");

    const passenger = await createUser(
      "rules-passenger",
      "passenger"
    );

    const otherDriver = await createUser(
      "rules-other-driver",
      "driver"
    );

    const driverPath = `users/${driver.localId}`;
    const passengerPath = `users/${passenger.localId}`;

    const rideRef = db
      .collection("rides")
      .doc(`rules-test-${suffix}`);

    createdDocuments.push(rideRef);

    await rideRef.set({
      driverId: driver.localId,
      passengerId: passenger.localId,
      status: "accepted",
      liveDistanceKm: 0,
      totalWaitSeconds: 0,
      isWaiting: false,
    });

    const ridePath = `rides/${rideRef.id}`;

    console.log("\n=== ZIZZR FIRESTORE SECURITY TESTS ===\n");

    await expectDenied(
      driver,
      driverPath,
      { earnings: 999999 },
      "Chauffeur kan eigen inkomsten niet manipuleren."
    );

    await expectDenied(
      driver,
      driverPath,
      { ratingSum: 500, ratingCount: 100 },
      "Chauffeur kan eigen rating niet manipuleren."
    );

    await expectDenied(
      passenger,
      driverPath,
      { ratingSum: 500, ratingCount: 100 },
      "Passagier kan chauffeursrating niet manipuleren."
    );

    await expectDenied(
      passenger,
      passengerPath,
      { role: "admin" },
      "Passagier kan zichzelf geen admin maken."
    );

    await expectDenied(
      passenger,
      passengerPath,
      { verificationStatus: "approved" },
      "Gebruiker kan eigen verificatie niet wijzigen."
    );

    await expectDenied(
      driver,
      driverPath,
      { isActive: false },
      "Chauffeur kan eigen activatiestatus niet wijzigen."
    );

    await expectDenied(
      driver,
      ridePath,
      { status: "arrived" },
      "Rechtstreekse aankomst geblokkeerd."
    );

    await expectDenied(
      driver,
      ridePath,
      { status: "started" },
      "Rechtstreekse ritstart geblokkeerd."
    );

    await expectDenied(
      driver,
      ridePath,
      { status: "completed", finalPrice: 9999 },
      "Rechtstreekse ritafronding geblokkeerd."
    );

    await expectDenied(
      driver,
      ridePath,
      { status: "cancelled" },
      "Rechtstreekse chauffeurannulering geblokkeerd."
    );

    await expectDenied(
      driver,
      ridePath,
      { liveDistanceKm: 500 },
      "Manipulatie van gereden afstand geblokkeerd."
    );

    await expectDenied(
      driver,
      ridePath,
      { totalWaitSeconds: 99999 },
      "Manipulatie van wachttijd geblokkeerd."
    );

    await expectDenied(
      otherDriver,
      ridePath,
      { driverId: otherDriver.localId },
      "Andere chauffeur kan rit niet overnemen."
    );

    // Positieve test: normale profielupdate moet werken.
    
// Test 14: goedgekeurde chauffeur mag online gaan.
const online = await patch(driver, driverPath, {
    isOnline: true,
  });
  
  assert.equal(
    online.status,
    200,
    JSON.stringify(online.body)
  );
  
  assert.equal(
    (await db.collection("users").doc(driver.localId).get())
      .data().isOnline,
    true
  );
  
  pass("Chauffeur mag zichzelf online zetten.");
  
  // Test 15: directe passagiersannulering moet worden geweigerd.
  await rideRef.update({
    status: "searching",
    driverId: null,
  });
  
  await expectDenied(
    passenger,
    ridePath,
    { status: "cancelled" },
    "Rechtstreekse passagiersannulering geblokkeerd."
  );
  
  assert.equal(
    (await rideRef.get()).data().status,
    "searching"
  );
  
    console.log(`\nSUCCESS: ${passed}/15 tests geslaagd.`);
  } finally {
    // Verwijder uitsluitend gegevens van deze test.
    for (const ref of createdDocuments) {
      await ref.delete();
    }

    for (const uid of createdUsers) {
      await auth.deleteUser(uid);
    }

    console.log("Testgegevens opgeruimd.");
  }
}

main().catch((error) => {
  console.error("\nTEST FAILED:", error);
  process.exitCode = 1;
});
