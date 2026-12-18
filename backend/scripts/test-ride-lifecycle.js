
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
const { calculateTripFare } = require("../fare_calculator");

const API = "http://127.0.0.1:3000";
const suffix = randomUUID();

const users = [];
let passed = 0;

function pass(message) {
  passed++;
  console.log(`PASS ${passed}: ${message}`);
}

async function createUser(label, role, options = {}) {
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

  await db.collection("users").doc(user.localId).set({
    name: label,
    email,
    phone: "0000000",
    role,
    verificationStatus:
      role === "driver" ? "approved" : "pending",
    isActive: true,
    isOnline: role === "driver",
    earnings: 0,
    ratingSum: 0,
    ratingCount: 0,
    activeRideId: null,
    ...options,
  });

  return user;
}

async function post(user, endpoint, data) {
  const response = await fetch(
    `${API}/api/rides/${endpoint}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${user.idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(30000),
    }
  );

  return {
    status: response.status,
    body: await response.json(),
  };
}

function expectSuccess(result) {
  assert.ok(
    result.status >= 200 && result.status < 300,
    JSON.stringify(result)
  );

  assert.equal(result.body.success, true);
}

function expectStatus(result, status) {
  assert.equal(
    result.status,
    status,
    JSON.stringify(result.body)
  );
}

async function getRide(rideId) {
  const snapshot = await db
    .collection("rides")
    .doc(rideId)
    .get();

  assert.ok(snapshot.exists);

  return snapshot.data();
}

async function getUser(user) {
  const snapshot = await db
    .collection("users")
    .doc(user.localId)
    .get();

  return snapshot.data();
}

const route = {
  pickup: {
    latitude: 5.8290555,
    longitude: -55.2101098,
  },
  destination: {
    latitude: 5.8377112,
    longitude: -55.1832334,
  },
};

async function main() {
  try {
    console.log("\n=== ZIZZR RIDE LIFECYCLE TESTS ===\n");

    const passenger = await createUser("passenger", "passenger");

    const passenger2 = await createUser("passenger2", "passenger");

    const driver1 = await createUser("driver1", "driver");

    const driver2 = await createUser("driver2", "driver");

    const inactiveDriver = await createUser(
      "inactive-driver",
      "driver",
      { isActive: false }
    );

    const offlineDriver = await createUser(
      "offline-driver",
      "driver",
      { isOnline: false }
    );

    // TEST 1: Twee gelijktijdige ritbestellingen.
    const firstQuote = await post(passenger, "create", {
      ...route,
      quoteOnly: true,
    });

    expectSuccess(firstQuote);

    const confirmedRoute = {
      ...route,
      expectedPricing: firstQuote.body.pricing.tariff,
      expectedPrice: firstQuote.body.price,
    };

    const orders = await Promise.all([
      post(passenger, "create", confirmedRoute),
      post(passenger, "create", confirmedRoute),
    ]);

    orders.forEach(expectSuccess);

    assert.equal(
      orders[0].body.rideId,
      orders[1].body.rideId
    );

    const rideId = orders[0].body.rideId;

    const activeRides = await db.collection("rides")
      .where("passengerId", "==", passenger.localId)
      .where("status", "in", [
        "searching",
        "accepted",
        "arrived",
        "started",
      ])
      .get();

    assert.equal(activeRides.size, 1);

    pass("Gelijktijdige bestellingen leveren slechts één actieve rit op.");

    // TEST 2: ActiveRideId van passagier.
    assert.equal(
      (await getUser(passenger)).activeRideId,
      rideId
    );

    pass("ActiveRideId van passagier correct opgeslagen.");

    // TEST 3: Inactieve chauffeur geweigerd.
    expectStatus(
      await post(inactiveDriver, "accept", { rideId }),
      403
    );

    pass("Inactieve chauffeur kan geen rit accepteren.");

    // TEST 4: Offline chauffeur geweigerd.
    expectStatus(
      await post(offlineDriver, "accept", { rideId }),
      403
    );

    pass("Offline chauffeur kan geen rit accepteren.");

    // TEST 5: Twee chauffeurs accepteren dezelfde rit.
    const attempts = await Promise.all([
      post(driver1, "accept", { rideId }),
      post(driver2, "accept", { rideId }),
    ]);

    const successful = attempts.filter(
      (result) => result.status === 200
    );

    const rejected = attempts.filter(
      (result) => result.status === 409
    );

    assert.equal(successful.length, 1);
    assert.equal(rejected.length, 1);

    const winner =
      attempts[0].status === 200 ? driver1 : driver2;

    const loser =
      attempts[0].status === 200 ? driver2 : driver1;

    assert.equal(
      (await getRide(rideId)).driverId,
      winner.localId
    );

    pass("Slechts één chauffeur wint bij gelijktijdige acceptatie.");

    // TEST 6: ActiveRideId van chauffeurs.
    assert.equal(
      (await getUser(winner)).activeRideId,
      rideId
    );

    assert.equal(
      (await getUser(loser)).activeRideId,
      null
    );

    pass("Alleen de toegewezen chauffeur krijgt een actieve rit.");

    // TEST 7: Prijsmanipulatie.
    const secondQuote = await post(
      passenger2,
      "create",
      {
        ...route,
        quoteOnly: true,
      }
    );

    expectSuccess(secondQuote);

    const secondOrder = await post(
      passenger2,
      "create",
      {
        ...route,
        expectedPricing: secondQuote.body.pricing.tariff,
        expectedPrice: secondQuote.body.price,

        // Bewust gemanipuleerde clientgegevens.
        price: 1,
        distanceKm: 0.01,
        finalPrice: 1,
        driverId: winner.localId,
      }
    );

    expectSuccess(secondOrder);

    const secondRideId = secondOrder.body.rideId;
    const secondRide = await getRide(secondRideId);

    const expectedPrice =
      Math.round(
        calculateTripFare(secondRide.distanceKm, secondRide.pricing) * 100
      ) / 100;

    assert.ok(secondRide.distanceKm > 0.01);
    assert.equal(secondRide.price, expectedPrice);
    assert.ok(secondRide.price > 1);
    assert.equal(secondRide.driverId, null);
    assert.equal(secondRide.finalPrice, undefined);

    pass("Backend negeert gemanipuleerde prijs, afstand en chauffeur.");

    // TEST 8: Chauffeur mag geen tweede actieve rit aannemen.
    expectStatus(
      await post(winner, "accept", {
        rideId: secondRideId,
      }),
      409
    );

    assert.equal(
      (await getRide(secondRideId)).status,
      "searching"
    );

    pass("Chauffeur kan geen tweede actieve rit accepteren.");

    // TEST 9: Onbevoegde passagier mag niet annuleren.
    expectStatus(
      await post(passenger2, "passenger-cancel", {
        rideId,
      }),
      403
    );

    assert.equal(
      (await getRide(rideId)).status,
      "accepted"
    );

    pass("Onbevoegde passagiersannulering geblokkeerd.");

    // TEST 10: Passagier mag na acceptatie niet annuleren.
    expectStatus(
      await post(passenger, "passenger-cancel", { rideId }),
      409
    );

    assert.equal((await getRide(rideId)).status, "accepted");
    assert.equal((await getUser(passenger)).activeRideId, rideId);
    assert.equal((await getUser(winner)).activeRideId, rideId);

    pass("Passagiersannulering na acceptatie geblokkeerd.");

    // Passagier mag ook na aankomst niet annuleren.
    const firstRideRef = db.collection("rides").doc(rideId);

    await firstRideRef.update({ status: "arrived" });

    expectStatus(
      await post(passenger, "passenger-cancel", { rideId }),
      409
    );

    assert.equal((await getRide(rideId)).status, "arrived");

    pass("Passagiersannulering na aankomst geblokkeerd.");

    // Herstel teststatus voor normale chauffeurannulering.
    await firstRideRef.update({ status: "accepted" });

    expectSuccess(
      await post(winner, "cancel", {
        rideId,
        reason: "driver_cancelled",
      })
    );

    const cancelled = await getRide(rideId);

    assert.equal(cancelled.status, "cancelled");
    assert.equal(cancelled.cancelledBy, winner.localId);
    assert.equal(cancelled.cancellationFee, 0);

    pass("Chauffeur behoudt annuleringsmogelijkheid.");

    // Controleer annulering voordat een chauffeur accepteert.
    const thirdOrder = await post(passenger, "create", confirmedRoute);

    expectSuccess(thirdOrder);

    const thirdRideId = thirdOrder.body.rideId;

    expectSuccess(
      await post(passenger, "passenger-cancel", {
        rideId: thirdRideId,
      })
    );

    assert.equal((await getRide(thirdRideId)).status, "cancelled");
    assert.equal((await getRide(thirdRideId)).cancelledBy, passenger.localId);
    assert.equal((await getUser(passenger)).activeRideId, null);

    pass("Passagier mag annuleren tijdens zoeken.");

// TEST 11: ActiveRideId opruimen.
    assert.equal(
      (await getUser(passenger)).activeRideId,
      null
    );

    assert.equal(
      (await getUser(winner)).activeRideId,
      null
    );

    pass("ActiveRideId bij beide gebruikers opgeruimd.");

    // TEST 12: Chauffeur kan opnieuw een rit accepteren.
    expectSuccess(
      await post(winner, "accept", {
        rideId: secondRideId,
      })
    );

    assert.equal(
      (await getUser(winner)).activeRideId,
      secondRideId
    );

    pass("Chauffeur kan na annulering opnieuw een rit accepteren.");

    // TEST 13: Gestarte rit kan niet worden geannuleerd.
    const secondRideRef = db
      .collection("rides")
      .doc(secondRideId);

    // Testfixture: simuleer een reeds gestarte rit.
    await secondRideRef.update({
      status: "started",
      liveDistanceKm: 5,
      totalWaitSeconds: 180,
      isWaiting: false,
      currentWaitStartedAt: null,
    });

    expectStatus(
      await post(passenger2, "passenger-cancel", {
        rideId: secondRideId,
      }),
      409
    );

    pass("Passagier kan een gestarte rit niet annuleren.");

    // TEST 14: Ritafronding en ActiveRideId.
    expectSuccess(
      await post(winner, "complete", {
        rideId: secondRideId,
      })
    );

    assert.equal(
      (await getRide(secondRideId)).status,
      "completed"
    );

    assert.equal(
      (await getUser(passenger2)).activeRideId,
      null
    );

    assert.equal(
      (await getUser(winner)).activeRideId,
      null
    );

    pass("Ritafronding ruimt beide actieve ritverwijzingen op.");

    // TEST 15: Definitieve prijs en inkomsten.
    const completed = await getRide(secondRideId);

    assert.ok(["day", "night"].includes(secondRide.pricing.tariff));
    assert.equal(secondRide.pricing.version, 2);
    assert.deepEqual(completed.pricing, secondRide.pricing);

    const expectedFinalFare =
      secondRide.pricing.tariff === "day" ? 125 : 145;

    assert.equal(completed.finalPrice, expectedFinalFare);
    assert.equal(completed.waitCost, 0);

    assert.equal(
      (await getUser(winner)).earnings,
      expectedFinalFare
    );

    pass("Definitieve prijs, wachtgeld en inkomsten correct.");

    console.log(
      `\nSUCCESS: ${passed}/18 tests geslaagd.`
    );

  } finally {
    // Verwijder uitsluitend gegevens van deze testaccounts.
    for (const uid of users) {
      const rides = await db.collection("rides")
        .where("passengerId", "==", uid)
        .get();

      for (const ride of rides.docs) {
        await ride.ref.delete();
      }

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
