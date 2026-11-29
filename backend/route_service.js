
"use strict";

async function calculateRouteDistance(pickup, destination) {
  const coordinates =
    `${pickup.longitude},${pickup.latitude};` +
    `${destination.longitude},${destination.latitude}`;

  const url =
    `https://router.project-osrm.org/route/v1/driving/` +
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

module.exports = { calculateRouteDistance };
