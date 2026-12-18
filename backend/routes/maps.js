"use strict";

const express = require("express");

const {
  searchAddress,
  reverseAddress,
} = require("../geocoding_service");

const { getRoute } = require("../route_service");

const router = express.Router();

const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_IP = 30;
const MAX_GLOBAL_REQUESTS = 120;
const MAX_TRACKED_IPS = 5000;
const MAX_CONCURRENT_ROUTES = 5;

const clients = new Map();

let globalWindow = {
  count: 0,
  expiresAt: Date.now() + WINDOW_MS,
};

let activeRoutes = 0;

function rateLimit(req, res, next) {
  const now = Date.now();
  const ip = req.ip || "unknown";

  for (const [key, value] of clients) {
    if (value.expiresAt <= now) {
      clients.delete(key);
    }
  }

  if (globalWindow.expiresAt <= now) {
    globalWindow = {
      count: 0,
      expiresAt: now + WINDOW_MS,
    };
  }

  if (globalWindow.count >= MAX_GLOBAL_REQUESTS) {
    return res.status(429).json({
      error: "De kaartdienst is druk. Probeer later opnieuw.",
    });
  }

  let client = clients.get(ip);

  if (!client) {
    if (clients.size >= MAX_TRACKED_IPS) {
      return res.status(503).json({
        error: "Kaartdienst tijdelijk bezet.",
      });
    }

    client = {
      count: 0,
      expiresAt: now + WINDOW_MS,
    };

    clients.set(ip, client);
  }

  if (client.count >= MAX_REQUESTS_PER_IP) {
    res.set(
      "Retry-After",
      String(Math.ceil((client.expiresAt - now) / 1000))
    );

    return res.status(429).json({
      error: "Te veel kaartverzoeken. Probeer later opnieuw.",
    });
  }

  client.count++;
  globalWindow.count++;

  next();
}

function isValidCoordinate(point) {
  return (
    point &&
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    point.latitude >= -90 &&
    point.latitude <= 90 &&
    point.longitude >= -180 &&
    point.longitude <= 180
  );
}

router.use(rateLimit);

router.post("/search", async (req, res) => {
  const query = req.body?.query;

  if (
    typeof query !== "string" ||
    query.trim().length < 3 ||
    query.trim().length > 150
  ) {
    return res.status(400).json({
      error: "Voer een geldig adres in.",
    });
  }

  try {
    const results = await searchAddress(query);

    return res.json({ results });
  } catch {
    return res.status(503).json({
      error: "Adres zoeken tijdelijk niet beschikbaar.",
    });
  }
});

router.post("/reverse", async (req, res) => {
  const point = req.body;

  if (!isValidCoordinate(point)) {
    return res.status(400).json({
      error: "Ongeldige coördinaten.",
    });
  }

  try {
    const result = await reverseAddress(
      point.latitude,
      point.longitude
    );

    return res.json({ result });
  } catch {
    return res.status(503).json({
      error: "Adres ophalen tijdelijk niet beschikbaar.",
    });
  }
});

router.post("/route", async (req, res) => {
  const { pickup, destination } = req.body || {};

  if (
    !isValidCoordinate(pickup) ||
    !isValidCoordinate(destination)
  ) {
    return res.status(400).json({
      error: "Ongeldige routecoördinaten.",
    });
  }

  if (activeRoutes >= MAX_CONCURRENT_ROUTES) {
    return res.status(503).json({
      error: "De routingdienst is druk. Probeer opnieuw.",
    });
  }

  activeRoutes++;

  try {
    const route = await getRoute(pickup, destination);

    return res.json(route);
  } catch {
    return res.status(503).json({
      error: "Routeberekening tijdelijk niet beschikbaar.",
    });
  } finally {
    activeRoutes--;
  }
});

module.exports = router;