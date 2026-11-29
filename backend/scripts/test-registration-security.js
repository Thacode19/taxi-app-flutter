
"use strict";

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

if (
  process.env.GCLOUD_PROJECT !== "demo-taxi-security" ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" ||
  process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8085"
) {
  throw new Error("STOP: Gebruik uitsluitend de Firebase Emulators.");
}

const { db, auth } = require("../firebase");

const suffix = randomUUID();
const users = [];
let passed = 0;

const FIRESTORE_URL =
  "http://127.0.0.1:8085/v1/projects/demo-taxi-security/databases/(default)/documents";

function pass(message) {
  passed++;
  console.log(`PASS ${passed}: ${message}`);
}

async function createAuthUser(label) {
  const email = `${label}-${suffix}@example.com`;

  const response = await fetch(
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

  assert.equal(response.status, 200);

  const user = await response.json();

  users.push(user.localId);

  return { ...user, email };
}

function firestoreValue(value) {
  if (value === null) {
    return { nullValue: null };
  }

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

  throw new Error("Niet-ondersteund datatype.");
}

function passengerData(user) {
  return {
    name: "Test Passenger",
    phone: "0000000",
    email: user.email,
    role: "passenger",
    activeRideId: null,
  };
}

function driverData(user) {
  return {
    uid: user.localId,
    name: "Test Driver",
    email: user.email,
    phone: "0000000",
    role: "driver",
    vehicle: "Toyota Vitz",
    licenseNumber: "TEST123",
    plateNumber: "TEST456",
    verificationStatus: "pending",
    isOnline: false,
    isActive: false,
    earnings: 0,
    ratingSum: 0,
    ratingCount: 0,
    activeRideId: null,
  };
}

async function registerProfile(
  user,
  data,
  targetUid = user.localId
) {
  const fields = {};

  for (const [key, value] of Object.entries(data)) {
    fields[key] = firestoreValue(value);
  }

  const response = await fetch(
    `${FIRESTORE_URL}:commit`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user.idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name:
                "projects/demo-taxi-security/databases/(default)/documents/users/" +
                targetUid,
              fields,
            },
            currentDocument: {
              exists: false,
            },
            updateTransforms: [
              {
                fieldPath: "createdAt",
                setToServerValue: "REQUEST_TIME",
              },
            ],
          },
        ],
      }),
    }
  );

  return {
    status: response.status,
    body: await response.json(),
  };
}

async function expectDenied(
  user,
  data,
  message,
  targetUid = user.localId
) {
  const result = await registerProfile(
    user,
    data,
    targetUid
  );

  assert.equal(
    result.status,
    403,
    JSON.stringify(result.body)
  );

  assert.equal(
    result.body.error?.status,
    "PERMISSION_DENIED"
  );

  const snapshot = await db
    .collection("users")
    .doc(targetUid)
    .get();

  assert.equal(snapshot.exists, false);

  pass(message);
}

async function main() {
  try {
    console.log(
      "\n=== ZIZZR REGISTRATION SECURITY TESTS ===\n"
    );

    // TEST 1: Normale passagiersregistratie.
    const passenger = await createAuthUser("passenger");

    const passengerResult = await registerProfile(
      passenger,
      passengerData(passenger)
    );

    assert.equal(
      passengerResult.status,
      200,
      JSON.stringify(passengerResult.body)
    );

    const passengerProfile = (
      await db.collection("users")
        .doc(passenger.localId)
        .get()
    ).data();

    assert.equal(passengerProfile.role, "passenger");
    assert.equal(passengerProfile.activeRideId, null);

    pass("Normale passagiersregistratie toegestaan.");

    // TEST 2: Normale chauffeursregistratie.
    const driver = await createAuthUser("driver");

    const driverResult = await registerProfile(
      driver,
      driverData(driver)
    );

    assert.equal(
      driverResult.status,
      200,
      JSON.stringify(driverResult.body)
    );

    const driverProfile = (
      await db.collection("users")
        .doc(driver.localId)
        .get()
    ).data();

    assert.equal(
      driverProfile.verificationStatus,
      "pending"
    );

    assert.equal(driverProfile.isActive, false);
    assert.equal(driverProfile.isOnline, false);
    assert.equal(driverProfile.earnings, 0);

    pass("Normale chauffeursregistratie toegestaan.");

    // TEST 3: Registreren als admin.
    const fakeAdmin = await createAuthUser("fake-admin");

    await expectDenied(
      fakeAdmin,
      {
        ...passengerData(fakeAdmin),
        role: "admin",
      },
      "Registratie als admin geblokkeerd."
    );

    // TEST 4: Zelf goedkeuren.
    const fakeApproved = await createAuthUser("approved");

    await expectDenied(
      fakeApproved,
      {
        ...driverData(fakeApproved),
        verificationStatus: "approved",
      },
      "Zelfgoedkeuring tijdens registratie geblokkeerd."
    );

    // TEST 5: Zelf activeren.
    const fakeActive = await createAuthUser("active");

    await expectDenied(
      fakeActive,
      {
        ...driverData(fakeActive),
        isActive: true,
      },
      "Zelfactivatie tijdens registratie geblokkeerd."
    );

    // TEST 6: Direct online registreren.
    const fakeOnline = await createAuthUser("online");

    await expectDenied(
      fakeOnline,
      {
        ...driverData(fakeOnline),
        isOnline: true,
      },
      "Online registreren zonder goedkeuring geblokkeerd."
    );

    // TEST 7: Inkomsten manipuleren.
    const fakeEarnings = await createAuthUser("earnings");

    await expectDenied(
      fakeEarnings,
      {
        ...driverData(fakeEarnings),
        earnings: 100000,
      },
      "Inkomstenmanipulatie tijdens registratie geblokkeerd."
    );

    // TEST 8: Rating manipuleren.
    const fakeRating = await createAuthUser("rating");

    await expectDenied(
      fakeRating,
      {
        ...driverData(fakeRating),
        ratingSum: 500,
        ratingCount: 100,
      },
      "Ratingmanipulatie tijdens registratie geblokkeerd."
    );

    // TEST 9: Actieve rit manipuleren.
    const fakeRide = await createAuthUser("active-ride");

    await expectDenied(
      fakeRide,
      {
        ...passengerData(fakeRide),
        activeRideId: "fake-ride-id",
      },
      "ActiveRideId manipulatie geblokkeerd."
    );

    // TEST 10: Extra adminveld toevoegen.
    const extraField = await createAuthUser("extra-field");

    await expectDenied(
      extraField,
      {
        ...passengerData(extraField),
        admin: true,
      },
      "Ongeautoriseerde registratievelden geblokkeerd."
    );

    // TEST 11: Profiel voor andere gebruiker aanmaken.
    const attacker = await createAuthUser("attacker");
    const target = await createAuthUser("target");

    await expectDenied(
      attacker,
      passengerData(attacker),
      "Profiel aanmaken voor andere gebruiker geblokkeerd.",
      target.localId
    );

    // TEST 12: Chauffeurs-UID manipuleren.
    const fakeUid = await createAuthUser("fake-uid");

    await expectDenied(
      fakeUid,
      {
        ...driverData(fakeUid),
        uid: passenger.localId,
      },
      "Chauffeurs-UID manipulatie geblokkeerd."
    );

    console.log(
      `\nSUCCESS: ${passed}/12 tests geslaagd.`
    );
  } finally {
    for (const uid of users) {
      await db.collection("users").doc(uid).delete();
      await auth.deleteUser(uid);
    }

    console.log("Testgegevens opgeruimd.");
  }
}

main().catch((error) => {
  console.error("\nTEST FAILED:", error);
  process.exitCode = 1;
});
