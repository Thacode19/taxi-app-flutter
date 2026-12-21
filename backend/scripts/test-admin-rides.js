"use strict";

const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const projectId = "demo-taxi-security";

if (
  process.env.GCLOUD_PROJECT !== projectId ||
  process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" ||
  process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8085" ||
  process.env.NODE_ENV === "production"
) {
  throw new Error("Tests uitsluitend toegestaan tegen lokale emulators.");
}

const { auth, db } = require("../firebase");
const { Timestamp } = require("firebase-admin/firestore");

const baseUrl = "http://127.0.0.1:3000";
const prefix = `admin-test-${randomUUID()}`;

const ids = {
  admin: `${prefix}-admin`,
  passenger: `${prefix}-passenger`,
  driver: `${prefix}-driver`,
};

const tokens = {};
const rideIds = [];
let passed = 0;

async function createAccount(role) {
  const uid = ids[role];
  const email = `${uid}@example.com`;
  const password = randomUUID();

  await auth.createUser({ uid, email, password });

  if (role === "admin") {
    await auth.setCustomUserClaims(uid, { admin: true });
  }

  await db.collection("users").doc(uid).set({
    role,
    name: `Test ${role}`,
    email,
    isActive: true,
    isOnline: role === "driver",
    verificationStatus: "approved",
    activeRideId: null,
  });

  const response = await fetch(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key",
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

  const data = await response.json();

  assert.equal(response.status, 200);
  assert.ok(data.idToken);

  tokens[role] = data.idToken;
}

async function request(path, role, body) {
  const response = await fetch(`${baseUrl}/api/admin${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      ...(role
        ? { Authorization: `Bearer ${tokens[role]}` }
        : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });

  return {
    status: response.status,
    data: await response.json(),
  };
}

async function test(name, action) {
  await action();
  passed++;
  console.log(`PASS ${passed}: ${name}`);
}

async function seedRide(status) {
  const id = `${prefix}-ride-${rideIds.length}`;
  rideIds.push(id);

  const assigned = status !== "searching";

  await db.collection("rides").doc(id).set({
    status,
    passengerId: ids.passenger,
    driverId: assigned ? ids.driver : null,
    price: 125,
    distanceKm: 5,
    liveDistanceKm: 0,
    totalWaitSeconds: 0,
    isWaiting: status === "arrived",
    currentWaitStartedAt:
      status === "arrived"
        ? Timestamp.fromMillis(Date.now() - 300000)
        : null,
    createdAt: Timestamp.now(),
  });

  await db.collection("users").doc(ids.passenger).update({
    activeRideId: id,
  });

  await db.collection("users").doc(ids.driver).update({
    activeRideId: assigned ? id : null,
  });

  return id;
}

function cancel(id, status, role = "admin", reason = "Test support cancellation") {
  return request("/rides/cancel", role, {
    rideId: id,
    expectedStatus: status,
    reason,
  });
}

async function getRide(id) {
  return (await db.collection("rides").doc(id).get()).data();
}

async function getUser(role) {
  return (await db.collection("users").doc(ids[role]).get()).data();
}

async function auditFor(id) {
  return db.collection("adminAuditLogs")
    .where("rideId", "==", id)
    .get();
}

async function main() {
  for (const role of Object.keys(ids)) {
    await createAccount(role);
  }

  const searching = await seedRide("searching");

  await test("Geen token: 401", async () => {
    assert.equal((await request("/rides/active")).status, 401);
  });

  await test("Passagier: 403", async () => {
    assert.equal(
      (await request("/rides/active", "passenger")).status, 403
    );
  });

  await test("Chauffeur: 403", async () => {
    assert.equal(
      (await request("/rides/active", "driver")).status, 403
    );
  });

  await test("Passagier mag niet administratief annuleren", async () => {
    assert.equal(
      (await cancel(searching, "searching", "passenger")).status, 403
    );
  });

  await test("Chauffeur mag niet administratief annuleren", async () => {
    assert.equal(
      (await cancel(searching, "searching", "driver")).status, 403
    );
  });

  await test("Admin kan actieve ritten ophalen", async () => {
    const result = await request("/rides/active", "admin");

    assert.equal(result.status, 200);
    assert.ok(result.data.rides.some((r) => r.id === searching));
  });

  await test("Ontbrekende reden wordt geweigerd", async () => {
    assert.equal(
      (await cancel(searching, "searching", "admin", "")).status, 400
    );
  });

  await test("Verouderde ritstatus wordt geweigerd", async () => {
    assert.equal((await cancel(searching, "accepted")).status, 409);
    assert.equal((await getRide(searching)).status, "searching");
  });

  await test("Searching annuleren", async () => {
    assert.equal((await cancel(searching, "searching")).status, 200);
    assert.equal((await getRide(searching)).status, "cancelled");
  });

  await test("Passagier correct vrijgegeven", async () => {
    assert.equal((await getUser("passenger")).activeRideId, null);
  });

  const accepted = await seedRide("accepted");

  await test("Accepted annuleren", async () => {
    assert.equal((await cancel(accepted, "accepted")).status, 200);
    assert.equal((await getRide(accepted)).status, "cancelled");
  });

  await test("Beide deelnemers vrijgegeven", async () => {
    assert.equal((await getUser("passenger")).activeRideId, null);
    assert.equal((await getUser("driver")).activeRideId, null);
  });

  await test("Auditlog correct opgeslagen", async () => {
    const snapshot = await auditFor(accepted);

    assert.equal(snapshot.size, 1);

    const log = snapshot.docs[0].data();

    assert.equal(log.adminId, ids.admin);
    assert.equal(log.previousStatus, "accepted");
    assert.equal(log.newStatus, "cancelled");
    assert.equal(log.reason, "Test support cancellation");
    assert.equal(log.releasedUsers.length, 2);
  });

  await test("Dubbele annulering zonder dubbele auditlog", async () => {
    const result = await cancel(accepted, "accepted");

    assert.equal(result.status, 200);
    assert.equal(result.data.alreadyCancelled, true);
    assert.equal((await auditFor(accepted)).size, 1);
  });

  // ADMIN CANCELLATION PRIVACY
  await test("Interne reden ontbreekt in ritdocument", async () => {
    const ride = await getRide(accepted);

    assert.equal(
      Object.hasOwn(ride, "adminCancellationReason"),
      false
    );

    assert.equal(ride.cancellationReason, "admin_cancelled");

    const logs = await auditFor(accepted);

    assert.equal(logs.size, 1);
    assert.equal(
      ride.adminCancellationAuditId,
      logs.docs[0].id
    );

    assert.equal(
      logs.docs[0].data().reason,
      "Test support cancellation"
    );
  });

  await test("Andere annuleringsreden wordt geweigerd", async () => {
    const result = await cancel(
      accepted,
      "accepted",
      "admin",
      "Andere interne reden"
    );

    assert.equal(result.status, 409);
    assert.equal((await auditFor(accepted)).size, 1);
  });

  await test("Herhaling met verkeerde status wordt geweigerd", async () => {
    const result = await cancel(accepted, "searching");

    assert.equal(result.status, 409);
    assert.equal((await auditFor(accepted)).size, 1);
  });

  await test("Herhaling verwijst naar originele auditlog", async () => {
    const result = await cancel(accepted, "accepted");
    const logs = await auditFor(accepted);

    assert.equal(result.status, 200);
    assert.equal(result.data.alreadyCancelled, true);
    assert.equal(result.data.auditId, logs.docs[0].id);
    assert.equal(logs.size, 1);
  });

  for (const role of ["passenger", "driver"]) {
    await test(`Interne reden onzichtbaar voor ${role}`, async () => {
      const response = await fetch(
        `http://127.0.0.1:8085/v1/projects/${projectId}` +
        `/databases/(default)/documents/rides/${accepted}`,
        {
          headers: {
            Authorization: `Bearer ${tokens[role]}`,
          },
          signal: AbortSignal.timeout(15000),
        }
      );

      assert.equal(response.status, 200);

      const document = await response.json();

      assert.ok(document.fields);

      assert.equal(
        Object.hasOwn(
          document.fields,
          "adminCancellationReason"
        ),
        false
      );

      assert.equal(
        document.fields.cancellationReason.stringValue,
        "admin_cancelled"
      );

      assert.equal(
        JSON.stringify(document).includes(
          "Test support cancellation"
        ),
        false
      );
    });
  }

  const arrived = await seedRide("arrived");

  await test("Arrived annuleren en wachtklok stoppen", async () => {
    assert.equal((await cancel(arrived, "arrived")).status, 200);

    const ride = await getRide(arrived);

    assert.equal(ride.status, "cancelled");
    assert.equal(ride.isWaiting, false);
    assert.equal(ride.currentWaitStartedAt, null);
    assert.ok(ride.totalWaitSeconds >= 299);
    assert.ok(ride.accruedWaitCost > 0);
    assert.equal(ride.cancellationFee, 0);
  });

  const started = await seedRide("started");

  await test("Started annuleren geweigerd", async () => {
    assert.equal((await cancel(started, "accepted")).status, 409);
    assert.equal((await getRide(started)).status, "started");
    assert.equal((await getUser("driver")).activeRideId, started);
    assert.equal((await auditFor(started)).size, 0);
  });

  const completed = await seedRide("completed");

  await test("Completed annuleren geweigerd", async () => {
    assert.equal((await cancel(completed, "accepted")).status, 409);
    assert.equal((await getRide(completed)).status, "completed");
  });

  const stale = await seedRide("accepted");
  const other = await seedRide("accepted");

  await test("Andere actieve rit niet overschrijven", async () => {
    assert.equal((await cancel(stale, "accepted")).status, 200);
    assert.equal((await getUser("passenger")).activeRideId, other);
    assert.equal((await getUser("driver")).activeRideId, other);
  });

  await test("Auditlog afgeschermd voor passagiers", async () => {
    assert.equal((await request("/audit", "passenger")).status, 403);
  });

  await test("Auditlog afgeschermd voor chauffeurs", async () => {
    assert.equal((await request("/audit", "driver")).status, 403);
  });

  await test("Admin kan auditlog ophalen", async () => {
    const result = await request("/audit", "admin");

    assert.equal(result.status, 200);
    assert.ok(result.data.logs.some((log) => log.rideId === accepted));
  });

  // DIRECT AUDIT SECURITY
  const auditSnapshot = await auditFor(accepted);
  const logId = auditSnapshot.docs[0].id;

  const firestoreUrl =
    `http://127.0.0.1:8085/v1/projects/${projectId}` +
    `/databases/(default)/documents/adminAuditLogs`;

  async function directRequest(method, url, role, body) {
    const response = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(role
          ? { Authorization: `Bearer ${tokens[role]}` }
          : {}),
      },
      body: body === undefined
        ? undefined
        : JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });

    return response.status;
  }

  const fakeLog = {
    fields: {
      action: { stringValue: "fake_action" },
    },
  };

  for (const role of ["passenger", "driver", "admin"]) {
    await test(`Direct audit lezen geblokkeerd: ${role}`, async () => {
      assert.equal(
        await directRequest("GET", `${firestoreUrl}/${logId}`, role),
        403
      );
    });

    await test(`Direct audit toevoegen geblokkeerd: ${role}`, async () => {
      assert.equal(
        await directRequest(
          "POST",
          `${firestoreUrl}?documentId=${prefix}-fake-${role}`,
          role,
          fakeLog
        ),
        403
      );
    });

    await test(`Direct audit wijzigen geblokkeerd: ${role}`, async () => {
      assert.equal(
        await directRequest(
          "PATCH",
          `${firestoreUrl}/${logId}`,
          role,
          fakeLog
        ),
        403
      );
    });

    await test(`Direct audit verwijderen geblokkeerd: ${role}`, async () => {
      assert.equal(
        await directRequest(
          "DELETE",
          `${firestoreUrl}/${logId}`,
          role
        ),
        403
      );
    });
  }

  await test("Anonieme audittoegang geblokkeerd", async () => {
    assert.equal(
      await directRequest("GET", `${firestoreUrl}/${logId}`, null),
      403
    );
  });

  await test("Directe auditlijst geblokkeerd voor admin", async () => {
    assert.equal(
      await directRequest("GET", firestoreUrl, "admin"),
      403
    );
  });

  await test("Originele auditlog blijft intact", async () => {
    const logs = await auditFor(accepted);

    assert.equal(logs.size, 1);
    assert.equal(logs.docs[0].data().action, "ride_cancelled");
    assert.equal(logs.docs[0].data().adminId, ids.admin);
  });

  await test("Niet-bestaande rit geeft 404", async () => {
    assert.equal(
      (await cancel(`${prefix}-missing`, "accepted")).status, 404
    );
  });
}

async function cleanup() {
  for (const id of rideIds) {
    const logs = await auditFor(id);

    for (const doc of logs.docs) {
      await doc.ref.delete();
    }

    await db.collection("rides").doc(id).delete();
  }

  for (const uid of Object.values(ids)) {
    await db.collection("users").doc(uid).delete();

    try {
      await auth.deleteUser(uid);
    } catch (error) {
      if (error.code !== "auth/user-not-found") throw error;
    }
  }
}

(async () => {
  try {
    await main();
    console.log(`\nALL ${passed} ADMIN API TESTS PASSED`);
  } catch (error) {
    console.error("TEST FAILED:", error);
    process.exitCode = 1;
  } finally {
    try {
      await cleanup();
      console.log("TEST DATA CLEANED UP");
    } catch (error) {
      console.error("Cleanup failed:", error);
      process.exitCode = 1;
    }

    await db.terminate();
  }
})();