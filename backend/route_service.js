"use strict";

const geoapify = require("./geoapify_provider");

const OSRM_BASE_URL = (
  process.env.OSRM_BASE_URL ||
  "https://router.project-osrm.org"
).replace(/\/+$/, "");

const CACHE_TTL_MS = 60 * 1000;
const MAX_CACHE_ENTRIES = 500;

const routeCache = new Map();
const pendingRequests = new Map();
const fullRouteCache = new Map();
const pendingFullRoutes = new Map();

const FULL_ROUTE_CACHE_TTL_MS = 60 * 1000;
const MAX_FULL_ROUTE_CACHE_ENTRIES = 100;
const MAX_PENDING_FULL_ROUTES = 5;

async function fetchRouteDistance(coordinates) {
  const url =
    `${OSRM_BASE_URL}/route/v1/driving/` +
    `${coordinates}?overview=false`;

  const response = await fetch(url, {
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error("Routeberekening mislukt.");
  }

  const data = await response.json();

  if (
    data.code !== "Ok" ||
    !Array.isArray(data.routes) ||
    data.routes.length === 0
  ) {
    throw new Error("Geen geldige route gevonden.");
  }

  const distanceMeters = data.routes[0].distance;

  if (!Number.isFinite(distanceMeters) || distanceMeters <= 0) {
    throw new Error("Ongeldige routeafstand.");
  }

  return distanceMeters / 1000;
}

async function calculateRouteDistance(pickup, destination) {
  if (process.env.GEOAPIFY_API_KEY?.trim()) {
    const route = await getRoute(pickup, destination);
    return route.distanceKm;
  }
  const coordinates =
    `${pickup.longitude},${pickup.latitude};` +
    `${destination.longitude},${destination.latitude}`;

  const cached = routeCache.get(coordinates);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.distanceKm;
  }

  if (cached) {
    routeCache.delete(coordinates);
  }

  if (pendingRequests.has(coordinates)) {
    return pendingRequests.get(coordinates);
  }

  const request = (async () => {
    const distanceKm = await fetchRouteDistance(coordinates);

    if (routeCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = routeCache.keys().next().value;
      routeCache.delete(oldestKey);
    }

    routeCache.set(coordinates, {
      distanceKm,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return distanceKm;
  })();

  pendingRequests.set(coordinates, request);

  try {
    return await request;
  } finally {
    pendingRequests.delete(coordinates);
  }
}

async function fetchFullRoute(pickup, destination) {
  if (process.env.GEOAPIFY_API_KEY?.trim()) {
    return geoapify.getRoute(pickup, destination);
  }
  const coordinates =
    `${pickup.longitude},${pickup.latitude};` +
    `${destination.longitude},${destination.latitude}`;

  const url =
    `${OSRM_BASE_URL}/route/v1/driving/` +
    `${coordinates}?overview=full&geometries=geojson`;

  const response = await fetch(url, {
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    throw new Error("Routeberekening mislukt.");
  }

  const data = await response.json();

  if (
    data.code !== "Ok" ||
    !Array.isArray(data.routes) ||
    data.routes.length === 0
  ) {
    throw new Error("Geen geldige route gevonden.");
  }

  const route = data.routes[0];

  if (
    !Number.isFinite(route.distance) ||
    route.distance <= 0 ||
    !Number.isFinite(route.duration) ||
    route.duration < 0 ||
    !Array.isArray(route.geometry?.coordinates)
  ) {
    throw new Error("Ongeldige routegegevens.");
  }

  return {
    distanceKm: route.distance / 1000,
    durationSeconds: route.duration,
    coordinates: route.geometry.coordinates,
  };
}

async function getRoute(pickup, destination) {
  const key =
    `${pickup.longitude},${pickup.latitude};` +
    `${destination.longitude},${destination.latitude}`;

  const cached = fullRouteCache.get(key);

  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  if (cached) {
    fullRouteCache.delete(key);
  }

  if (pendingFullRoutes.has(key)) {
    return pendingFullRoutes.get(key);
  }

  if (pendingFullRoutes.size >= MAX_PENDING_FULL_ROUTES) {
    throw new Error("Routingdienst tijdelijk bezet.");
  }

  const request = (async () => {
    const data = await fetchFullRoute(pickup, destination);

    if (
      fullRouteCache.size >= MAX_FULL_ROUTE_CACHE_ENTRIES
    ) {
      fullRouteCache.delete(
        fullRouteCache.keys().next().value
      );
    }

    fullRouteCache.set(key, {
      data,
      expiresAt: Date.now() + FULL_ROUTE_CACHE_TTL_MS,
    });

    if (routeCache.size >= MAX_CACHE_ENTRIES) {
      routeCache.delete(routeCache.keys().next().value);
    }

    routeCache.set(key, {
      distanceKm: data.distanceKm,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return data;
  })();

  pendingFullRoutes.set(key, request);

  try {
    return await request;
  } finally {
    pendingFullRoutes.delete(key);
  }
}

module.exports = {  calculateRouteDistance,
  getRoute, };