
"use strict";

require("dotenv").config();

const express = require("express");

const app = express();
const PORT = process.env.PORT || 3000;
const { requireAuth } = require("./middleware/auth");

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

  const rideRoutes = require("./routes/rides");

  app.use("/api/rides", rideRoutes);
    
app.listen(PORT, "0.0.0.0", () => {
  console.log(`Zizzr API draait op poort ${PORT}`);
});
