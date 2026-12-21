"use strict";

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const { requireAuth } = require("./middleware/auth");
const rideRoutes = require("./routes/rides");
const mapRoutes = require("./routes/maps");

const app = express();
const PORT = process.env.PORT || 3000;

app.disable("x-powered-by");

const allowedOrigins = new Set(
  (process.env.ZIZZR_WEB_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean)
);

if (
  process.env.NODE_ENV === "development" &&
  process.env.GCLOUD_PROJECT === "demo-taxi-security"
) {
  allowedOrigins.add("http://localhost:8080");
  allowedOrigins.add("http://127.0.0.1:8080");
}

app.use(cors({
  origin(origin, callback) {
    callback(null, !origin || allowedOrigins.has(origin));
  },
  methods: ["GET", "POST", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "Accept"],
  credentials: false,
  maxAge: 600,
}));

app.use(express.json({ limit: "32kb" }));

app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    service: "zizzr-api",
  });
});

app.get("/api/me", requireAuth, (req, res) => {
  res.status(200).json({
    uid: req.user.uid,
  });
});

app.use("/api/rides", rideRoutes);
app.use("/api/maps", mapRoutes);
app.use("/api/admin", require("./routes/admin"));

app.use((req, res) => {
  res.status(404).json({
    error: "Endpoint niet gevonden.",
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Zizzr API draait op poort ${PORT}`);
});