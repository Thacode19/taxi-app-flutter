"use strict";

const geoapify = require("./geoapify_provider");

const NOMINATIM_BASE_URL = (
  process.env.NOMINATIM_BASE_URL ||
  "https://nominatim.openstreetmap.org"
).replace(/\/+$/, "");

const USER_AGENT =
  process.env.MAPS_USER_AGENT || "Zizzr/1.0";

const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 1000;
const REQUEST_INTERVAL_MS = 1100;
const MAX_PENDING_REQUESTS = 10;

const cache = new Map();
const pending = new Map();

let queue = Promise.resolve();
let lastRequestAt = 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function scheduleRequest(task) {
  const request = queue.then(async () => {
    const remaining =
      REQUEST_INTERVAL_MS - (Date.now() - lastRequestAt);

    if (remaining > 0) {
      await sleep(remaining);
    }

    lastRequestAt = Date.now();

    return task();
  });

  queue = request.catch(() => {});

  return request;
}

async function requestNominatim(path, params) {
  const query = new URLSearchParams(params);
  const url = `${NOMINATIM_BASE_URL}${path}?${query}`;
  const key = url;

  const cached = cache.get(key);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  if (cached) {
    cache.delete(key);
  }

  if (pending.has(key)) {
    return pending.get(key);
  }

  if (pending.size >= MAX_PENDING_REQUESTS) {
    const error = new Error(
      "De adreszoekdienst is druk. Probeer opnieuw."
    );

    error.status = 503;
    throw error;
  }

  const request = scheduleRequest(async () => {
    let data;

if (process.env.GEOAPIFY_API_KEY?.trim()) {
  if (path === "/search") {
    data = await geoapify.searchAddress(params.q);
  } else if (path === "/reverse") {
    data = await geoapify.reverseAddress(
      Number(params.lat),
      Number(params.lon)
    );
  } else {
    throw new Error("Onbekende adresaanvraag.");
  }
} else {
  const response = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      "Accept": "application/json",
      "Accept-Language": "nl",
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    throw new Error(
      "Adreszoekdienst tijdelijk niet beschikbaar."
    );
  }

  data = await response.json();
}
    if (cache.size >= MAX_CACHE_ENTRIES) {
      cache.delete(cache.keys().next().value);
    }

    cache.set(key, {
      data,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return data;
  });

  pending.set(key, request);

  try {
    return await request;
  } finally {
    pending.delete(key);
  }
}

async function searchAddress(query) {
  return requestNominatim("/search", {
    q: query.trim(),
    format: "jsonv2",
    countrycodes: "sr",
    limit: "5",
    addressdetails: "1",
  });
}

async function reverseAddress(latitude, longitude) {
  return requestNominatim("/reverse", {
    lat: String(latitude),
    lon: String(longitude),
    format: "jsonv2",
    addressdetails: "1",
  });
}

module.exports = {
  searchAddress,
  reverseAddress,
};