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
      routes: [
        {
          distance: 5000,
          duration: 600,
          geometry: {
            coordinates: [
              [-55.173, 5.852],
              [-55.164, 5.824],
            ],
          },
        },
      ],
    }),
  };
};

const {
  getRoute,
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

  const first = await getRoute(pickup, destination);

  assert.equal(first.distanceKm, 5);
  assert.equal(first.durationSeconds, 600);
  assert.equal(first.coordinates.length, 2);
  assert.equal(requestCount, 1);

  console.log("PASS 1/5: Volledige route correct.");

  const second = await getRoute(pickup, destination);

  assert.deepEqual(second, first);
  assert.equal(requestCount, 1);

  console.log("PASS 2/5: Volledige routecache werkt.");

  const distance = await calculateRouteDistance(
    pickup,
    destination
  );

  assert.equal(distance, 5);
  assert.equal(requestCount, 1);

  console.log("PASS 3/5: Afstand hergebruikt voor ritprijs.");

  const otherDestination = {
    latitude: 5.810,
    longitude: -55.180,
  };

  const results = await Promise.all([
    getRoute(pickup, otherDestination),
    getRoute(pickup, otherDestination),
    getRoute(pickup, otherDestination),
  ]);

  assert.equal(results.length, 3);
  assert.deepEqual(results[0], results[1]);
  assert.deepEqual(results[1], results[2]);
  assert.equal(requestCount, 2);

  console.log("PASS 4/5: Gelijktijdige routes gebundeld.");

  const failedDestination = {
    latitude: 5.790,
    longitude: -55.200,
  };

  shouldFail = true;

  await assert.rejects(
    getRoute(pickup, failedDestination),
    /Routeberekening mislukt/
  );

  shouldFail = false;

  const recovered = await getRoute(
    pickup,
    failedDestination
  );

  assert.equal(recovered.distanceKm, 5);
  assert.equal(requestCount, 4);

  console.log("PASS 5/5: Herstel na providerfout.");

  console.log("\nALLE FULL ROUTE CACHE TESTS GESLAAGD");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});