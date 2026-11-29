
"use strict";

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const PROJECT = "demo-taxi-security";

if (
  process.env.GCLOUD_PROJECT !== PROJECT ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" ||
  process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8085"
) {
  throw new Error("Tests mogen uitsluitend op de emulators draaien.");
}

const { db, auth } = require("../firebase");

const AUTH_URL = "http://127.0.0.1:9099";
const FIRESTORE_URL =
  `http://127.0.0.1:8085/v1/projects/${PROJECT}/databases/(default)/documents`;

const suffix = randomUUID();
const users = [];
const rides = [];
let passed = 0;

async function createUser(label, role, extra = {}) {
  const email = `${label}-${suffix}@example.com`;
  const password = "TestPassword123!";

  const response = await fetch(
    `${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key`,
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

  const user = await response.json();

  assert.equal(response.status, 200, JSON.stringify(user));

  users.push(user.localId);

  await db.collection("users").doc(user.localId).set({
    name: label,
    email,
    phone: "0000000",
    role,
    verificationStatus: role === "driver" ? "approved" : "pending",
    isActive: true,
    isOnline: role === "driver",
    activeRideId: null,
    vehicle: "Toyota Vitz",
    plateNumber: "TEST-01",
    licenseNumber: "PRIVATE-123",
    earnings: 500,
    ratingSum: 9,
    ratingCount: 2,
    ...extra,
  });

  return user;
}

async function read(user, path) {
  const response = await fetch(
    `${FIRESTORE_URL}/${path}`,
    {
      headers: user
        ? { Authorization: `Bearer ${user.idToken}` }
        : {},
    }
  );

  return {
    status: response.status,
    body: await response.json(),
  };
}

async function expectRead(user, path, allowed, label) {
  const result = await read(user, path);

  assert.equal(
    result.status,
    allowed ? 200 : 403,
    `${label}: ${JSON.stringify(result.body)}`
  );

  if (!allowed) {
    assert.equal(result.body.error.status, "PERMISSION_DENIED");
  }

  passed++;
  console.log(`PASS ${passed}: ${label}`);

  return result.body;
}

async function expectSearchingQuery(user, allowed, label) {
  const response = await fetch(
    `${FIRESTORE_URL}:runQuery`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user.idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: "rides" }],
          where: {
            fieldFilter: {
              field: { fieldPath: "status" },
              op: "EQUAL",
              value: { stringValue: "searching" },
            },
          },
          orderBy: [
            {
              field: { fieldPath: "createdAt" },
              direction: "ASCENDING",
            },
          ],
        },
      }),
    }
  );

  const body = await response.json();

  assert.equal(
    response.status,
    allowed ? 200 : 403,
    `${label}: ${JSON.stringify(body)}`
  );

  if (allowed) {
    assert.ok(body.some((item) => item.document));
  } else {
    assert.equal(body.error.status, "PERMISSION_DENIED");
  }

  passed++;
  console.log(`PASS ${passed}: ${label}`);
}

async function main() {
  console.log("\n=== ZIZZR PRIVACY SECURITY TESTS ===\n");

  try {
    const passenger = await createUser("passenger", "passenger");
    const stranger = await createUser("stranger", "passenger");
    const driver = await createUser("driver", "driver");
    const otherDriver = await createUser("other-driver", "driver");

    const pendingDriver = await createUser(
      "pending-driver",
      "driver",
      {
        verificationStatus: "pending",
        isActive: false,
        isOnline: false,
      }
    );

    const inactiveDriver = await createUser(
      "inactive-driver",
      "driver",
      {
        isActive: false,
        isOnline: false,
      }
    );

    const admin = await createUser("admin", "admin");

    await auth.setCustomUserClaims(admin.localId, {
      admin: true,
    });

    const loginResponse = await fetch(
      `${AUTH_URL}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: `admin-${suffix}@example.com`,
          password: "TestPassword123!",
          returnSecureToken: true,
        }),
      }
    );

    const adminLogin = await loginResponse.json();

    assert.equal(loginResponse.status, 200);
    admin.idToken = adminLogin.idToken;

    const rideRef = db.collection("rides").doc();
    rides.push(rideRef.id);

    await rideRef.set({
      passengerId: passenger.localId,
      driverId: null,
      status: "searching",
      createdAt: new Date(),
    });

    const driverPath = `users/${driver.localId}`;
    const ridePath = `rides/${rideRef.id}`;

    await expectRead(
      driver, driverPath, true,
      "Chauffeur mag eigen profiel lezen."
    );

    await expectRead(
      passenger, driverPath, false,
      "Passagier mag geen privechauffeursprofiel lezen."
    );

    await expectRead(
      otherDriver, driverPath, false,
      "Andere chauffeur mag geen priveprofiel lezen."
    );

    await expectRead(
      null, driverPath, false,
      "Niet-ingelogde gebruiker heeft geen profieltoegang."
    );

    await expectRead(
      admin, driverPath, true,
      "Admin behoudt profieltoegang."
    );

    await expectRead(
      stranger, `users/${passenger.localId}`, false,
      "Andermans passagiersprofiel is beschermd."
    );

    await expectRead(
      passenger, ridePath, true,
      "Passagier mag eigen zoekende rit lezen."
    );

    await expectRead(
      stranger, ridePath, false,
      "Andere passagier mag zoekende rit niet lezen."
    );

    await expectRead(
      driver, ridePath, true,
      "Goedgekeurde actieve chauffeur mag zoekende rit lezen."
    );

    await expectRead(
      pendingDriver, ridePath, false,
      "Niet-goedgekeurde chauffeur heeft geen toegang."
    );

    await expectRead(
      inactiveDriver, ridePath, false,
      "Inactieve chauffeur heeft geen toegang."
    );

    await expectRead(
      null, ridePath, false,
      "Niet-ingelogde gebruiker heeft geen rittoegang."
    );

    await expectSearchingQuery(
      driver, true,
      "Chauffeursdashboard mag beschikbare ritten ophalen."
    );

    await expectSearchingQuery(
      stranger, false,
      "Passagier mag beschikbare ritten niet opvragen."
    );

    await expectSearchingQuery(
      pendingDriver, false,
      "Niet-goedgekeurde chauffeur mag rittenlijst niet lezen."
    );

    // Gebruik de echte backend om driverInfo te genereren.
    const acceptResponse = await fetch(
      "http://127.0.0.1:3000/api/rides/accept",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${driver.idToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          rideId: rideRef.id,
        }),
      }
    );

    const acceptBody = await acceptResponse.json();

    assert.equal(
      acceptResponse.status,
      200,
      JSON.stringify(acceptBody)
    );

    const acceptedRide = (await rideRef.get()).data();

    assert.equal(acceptedRide.status, "accepted");
    assert.equal(acceptedRide.driverId, driver.localId);

    assert.deepEqual(acceptedRide.driverInfo, {
      name: "driver",
      phone: "0000000",
      vehicle: "Toyota Vitz",
      plateNumber: "TEST-01",
      ratingCount: 2,
      averageRating: 4.5,
    });

    passed++;
    console.log(
      `PASS ${passed}: Backend deelt uitsluitend toegestane chauffeursgegevens.`
    );

    await expectRead(
      passenger, ridePath, true,
      "Passagier behoudt toegang na acceptatie."
    );

    await expectRead(
      driver, ridePath, true,
      "Toegewezen chauffeur behoudt toegang."
    );

    await expectRead(
      otherDriver, ridePath, false,
      "Andere chauffeur verliest toegang na acceptatie."
    );

    await expectRead(
      stranger, ridePath, false,
      "Onbetrokken passagier heeft geen toegang."
    );

    await expectRead(
      admin, ridePath, true,
      "Admin behoudt toegang tot geaccepteerde rit."
    );

    await expectRead(
      passenger, driverPath, false,
      "Ook na acceptatie blijft het priveprofiel beschermd."
    );

    console.log(`\nSUCCESS: ${passed}/22 tests geslaagd.`);
  } finally {
    for (const rideId of rides) {
      await db.collection("rides").doc(rideId).delete();
    }

    for (const uid of users) {
      await db.collection("users").doc(uid).delete();
      await auth.deleteUser(uid);
    }

    console.log("Testgegevens opgeruimd.");
  }
}

main().catch((error) => {
  console.error("TEST FAILED:", error);
  process.exitCode = 1;
});
