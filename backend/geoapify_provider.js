"use strict";

async function request(path, params) {
  const apiKey = process.env.GEOAPIFY_API_KEY?.trim();

  if (!apiKey) {
    throw new Error("GEOAPIFY_API_KEY ontbreekt.");
  }

  const url = new URL(
    `https://api.geoapify.com/v1/${path}`
  );

  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, String(value));
  }

  url.searchParams.set("apiKey", apiKey);

  let response;

  try {
    response = await fetch(url, {
      headers: {
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error("Geoapify tijdelijk niet bereikbaar.");
  }

  if (!response.ok) {
    throw new Error(`Geoapify HTTP ${response.status}`);
  }

  return response.json();
}

function normalizeAddress(item) {
  return {
    display_name: item.formatted || "Onbekend adres",
    lat: String(item.lat),
    lon: String(item.lon),
    address: {
      road: item.street || "",
      pedestrian: "",
      suburb: item.suburb || item.district || "",
      house_number: item.housenumber || "",
      city: item.city || "",
      country: item.country || "",
    },
  };
}

async function searchAddress(query) {
  const data = await request("geocode/search", {
    text: query.trim(),
    filter: "countrycode:sr",
    bias: "proximity:-55.1708,5.852",
    lang: "nl",
    limit: 5,
    format: "json",
  });

  if (!Array.isArray(data.results)) {
    throw new Error("Ongeldige zoekresultaten.");
  }

  return data.results
    .filter(
      (item) =>
        Number.isFinite(item.lat) &&
        Number.isFinite(item.lon)
    )
    .map(normalizeAddress);
}

async function reverseAddress(latitude, longitude) {
  const data = await request("geocode/reverse", {
    lat: latitude,
    lon: longitude,
    lang: "nl",
    limit: 1,
    format: "json",
  });

  if (!data.results?.length) {
    throw new Error("Geen adres gevonden.");
  }

  return normalizeAddress(data.results[0]);
}

async function getRoute(pickup, destination) {
  const waypoints =
    `${pickup.latitude},${pickup.longitude}|` +
    `${destination.latitude},${destination.longitude}`;

  const data = await request("routing", {
    waypoints,
    mode: "drive",
    units: "metric",
    lang: "nl",
    format: "geojson",
  });

  const route = data.features?.[0];

  if (!route) {
    throw new Error("Geen geldige route gevonden.");
  }

  const distance = route.properties?.distance;
  const duration = route.properties?.time;
  const geometry = route.geometry;

  let coordinates;

  if (geometry?.type === "MultiLineString") {
    coordinates = geometry.coordinates.flat(1);
  } else if (geometry?.type === "LineString") {
    coordinates = geometry.coordinates;
  }

  if (
    !Number.isFinite(distance) ||
    distance <= 0 ||
    !Number.isFinite(duration) ||
    duration < 0 ||
    !Array.isArray(coordinates) ||
    coordinates.length < 2 ||
    !coordinates.every(
      (point) =>
        Array.isArray(point) &&
        Number.isFinite(point[0]) &&
        Number.isFinite(point[1]) &&
        Math.abs(point[0]) <= 180 &&
        Math.abs(point[1]) <= 90
    )
  ) {
    throw new Error("Ongeldige routegegevens.");
  }

  return {
    distanceKm: distance / 1000,
    durationSeconds: duration,
    coordinates,
  };
}

module.exports = {
  searchAddress,
  reverseAddress,
  getRoute,
};