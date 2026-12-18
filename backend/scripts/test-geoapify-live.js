"use strict";

const path = require("node:path");
const assert = require("node:assert/strict");

require("dotenv").config({
  path: path.join(__dirname, "../.env"),
  quiet: true,
});

const {
  searchAddress,
  reverseAddress,
  getRoute,
} = require("../geoapify_provider");

async function run() {
  assert.ok(
    process.env.GEOAPIFY_API_KEY?.trim(),
    "API-key ontbreekt."
  );

  console.log("PASS 1/5: API-key geladen.");

  const waterkant = await searchAddress(
    "Waterkant Paramaribo"
  );

  assert.ok(waterkant.length > 0);

  console.log("PASS 2/5: Waterkant gevonden.");
  console.log(waterkant);

  const hermitage = await searchAddress(
    "Hermitage Mall Paramaribo"
  );

  assert.ok(hermitage.length > 0);

  console.log("PASS 3/5: Zoekresultaten Hermitage Mall.");
  console.log(hermitage);

  const address = await reverseAddress(
    5.825,
    -55.155
  );

  assert.ok(address.display_name);

  console.log("PASS 4/5: Reverse geocoding werkt.");
  console.log(address);

  const route = await getRoute(
    {
      latitude: 5.852,
      longitude: -55.173,
    },
    {
      latitude: 5.825,
      longitude: -55.155,
    }
  );

  assert.ok(route.distanceKm > 0);
  assert.ok(route.coordinates.length > 1);

  console.log("PASS 5/5: Routing werkt.");

  console.log({
    distanceKm: route.distanceKm,
    durationMinutes: route.durationSeconds / 60,
    routePoints: route.coordinates.length,
  });

  console.log("\nALLE GEOAPIFY LIVE TESTS GESLAAGD");
}

run().catch((error) => {
  console.error("FAILED:", error.message);
  process.exitCode = 1;
});