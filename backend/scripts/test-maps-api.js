"use strict";

const assert = require("node:assert/strict");
const express = require("express");

const realFetch = global.fetch;

let providerRequests = 0;
let shouldFail = false;

global.fetch = async (url, options) => {
  const target = new URL(url);

  if (target.hostname === "127.0.0.1") {
    return realFetch(url, options);
  }

  providerRequests++;

  if (shouldFail) {
    return { ok: false };
  }

  if (target.pathname === "/search") {
    return {
      ok: true,
      json: async () => [
        {
          display_name: "Waterkant, Paramaribo, Suriname",
          lat: "5.825",
          lon: "-55.155",
        },
      ],
    };
  }

  if (target.pathname === "/reverse") {
    return {
      ok: true,
      json: async () => ({
        display_name: "Waterkant, Paramaribo",
        address: {
          road: "Waterkant",
          city: "Paramaribo",
        },
      }),
    };
  }

  if (target.pathname.startsWith("/route/")) {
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
                [-55.155, 5.825],
              ],
            },
          },
        ],
      }),
    };
  }

  throw new Error("Onverwacht providerverzoek.");
};

const mapRoutes = require("../routes/maps");

const app = express();

app.use(express.json({ limit: "32kb" }));
app.use("/api/maps", mapRoutes);

let server;
let baseUrl;

async function post(path, body) {
  const response = await realFetch(
    `${baseUrl}/api/maps/${path}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }
  );

  return {
    status: response.status,
    data: await response.json(),
  };
}

async function run() {
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });

  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const pickup = {
    latitude: 5.852,
    longitude: -55.173,
  };

  const destination = {
    latitude: 5.825,
    longitude: -55.155,
  };

  // TEST 1
  const search = await post("search", {
    query: "Waterkant",
  });

  assert.equal(search.status, 200);
  assert.equal(search.data.results.length, 1);

  console.log("PASS 1/12: Adres zoeken zonder login.");

  // TEST 2
  const emptySearch = await post("search", {
    query: "",
  });

  assert.equal(emptySearch.status, 400);

  console.log("PASS 2/12: Lege zoekopdracht geweigerd.");

  // TEST 3
  const longSearch = await post("search", {
    query: "a".repeat(151),
  });

  assert.equal(longSearch.status, 400);

  console.log("PASS 3/12: Te lange zoekopdracht geweigerd.");

  // TEST 4
  const invalidSearch = await post("search", {
    query: 12345,
  });

  assert.equal(invalidSearch.status, 400);

  console.log("PASS 4/12: Ongeldig zoektype geweigerd.");

  // TEST 5
  const reverse = await post("reverse", pickup);

  assert.equal(reverse.status, 200);
  assert.equal(reverse.data.result.address.road, "Waterkant");

  console.log("PASS 5/12: Coördinaten naar adres.");

  // TEST 6
  const invalidReverse = await post("reverse", {
    latitude: 100,
    longitude: -55,
  });

  assert.equal(invalidReverse.status, 400);

  console.log("PASS 6/12: Ongeldige breedtegraad geweigerd.");

  // TEST 7
  const route = await post("route", {
    pickup,
    destination,
  });

  assert.equal(route.status, 200);
  assert.equal(route.data.distanceKm, 5);
  assert.equal(route.data.durationSeconds, 600);
  assert.equal(route.data.coordinates.length, 2);

  console.log("PASS 7/12: Volledige route zonder login.");

  // TEST 8
  const invalidRoute = await post("route", {
    pickup,
  });

  assert.equal(invalidRoute.status, 400);

  console.log("PASS 8/12: Ontbrekende bestemming geweigerd.");

  // TEST 9
  const invalidLongitude = await post("route", {
    pickup,
    destination: {
      latitude: 5.8,
      longitude: 200,
    },
  });

  assert.equal(invalidLongitude.status, 400);

  console.log("PASS 9/12: Ongeldige lengtegraad geweigerd.");

  // TEST 10
  const requestsBeforeCache = providerRequests;

  await post("search", { query: "Waterkant" });
  await post("reverse", pickup);
  await post("route", { pickup, destination });

  assert.equal(providerRequests, requestsBeforeCache);

  console.log("PASS 10/12: Alle drie caches werken.");

  // TEST 11
  shouldFail = true;

  const failure = await post("route", {
    pickup,
    destination: {
      latitude: 5.9,
      longitude: -55.2,
    },
  });

  assert.equal(failure.status, 503);

  shouldFail = false;

  console.log("PASS 11/12: Providerfout correct afgehandeld.");

  // TEST 12
  let rateLimited = false;

  for (let i = 0; i < 35; i++) {
    const response = await post("search", {
      query: "Waterkant",
    });

    if (response.status === 429) {
      rateLimited = true;
      break;
    }

    assert.equal(response.status, 200);
  }

  assert.equal(rateLimited, true);

  console.log("PASS 12/12: Verzoeklimiet werkt.");

  console.log("\nALLE MAPS API TESTS GESLAAGD");
}

run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    global.fetch = realFetch;

    if (server) {
      server.close();
    }
  });