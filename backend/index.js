"use strict";

require("dotenv").config();

const express = require("express");
const { requireAuth } = require("./middleware/auth");
const rideRoutes = require("./routes/rides");
const mapRoutes = require("./routes/maps");

const app = express();
const PORT = process.env.PORT || 3000;

app.disable("x-powered-by");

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