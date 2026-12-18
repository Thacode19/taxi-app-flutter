"use strict";

const assert = require("node:assert/strict");

let requestCount = 0;
let shouldFail = false;

global.fetch = async () => {
  requestCount++;

  await new Promise((resolve) => setTimeout(resolve, 50));

  if (shouldFail) {
    return { ok: false };
  }

  return {
    ok: true,
    json: async () => ({
      code: "Ok",
      routes: [{ distance: 5000 }],
    }),
  };
};

const {
  calculateRouteDistance,
} = require("../route_service");

async function run() {
  const pickup = {
    latitude: 5.852,
    longitude: -55.173,
  };

  const destination = {
    latitude: 5.824,
    longitude: -55.164,
  };

  const first = await calculateRouteDistance(
    pickup,
    destination
  );

  assert.equal(first, 5);
  assert.equal(requestCount, 1);
  console.log("PASS 1/5: Correcte routeafstand.");

  const second = await calculateRouteDistance(
    pickup,
    destination
  );

  assert.equal(second, 5);
  assert.equal(requestCount, 1);
  console.log("PASS 2/5: Cache wordt gebruikt.");

  const otherDestination = {
    latitude: 5.810,
    longitude: -55.180,
  };

  await calculateRouteDistance(pickup, otherDestination);

  assert.equal(requestCount, 2);
  console.log("PASS 3/5: Nieuwe route apart berekend.");

  const concurrentDestination = {
    latitude: 5.800,
    longitude: -55.190,
  };

  const results = await Promise.all([
    calculateRouteDistance(pickup, concurrentDestination),
    calculateRouteDistance(pickup, concurrentDestination),
    calculateRouteDistance(pickup, concurrentDestination),
  ]);

  assert.deepEqual(results, [5, 5, 5]);
  assert.equal(requestCount, 3);
  console.log("PASS 4/5: Gelijktijdige verzoeken gebundeld.");

  const failedDestination = {
    latitude: 5.790,
    longitude: -55.200,
  };

  shouldFail = true;

  await assert.rejects(
    calculateRouteDistance(pickup, failedDestination),
    /Routeberekening mislukt/
  );

  shouldFail = false;

  const recovered = await calculateRouteDistance(
    pickup,
    failedDestination
  );

  assert.equal(recovered, 5);
  assert.equal(requestCount, 5);
  console.log("PASS 5/5: Herstel na providerfout.");

  console.log("\nALLE ROUTECACHE TESTS GESLAAGD");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});