"use strict";

const { auth } = require("../firebase");

async function requireAdmin(req, res, next) {
  const header = req.headers.authorization || "";

  if (!header.startsWith("Bearer ")) {
    return res.status(401).json({
      error: "Authenticatie vereist.",
    });
  }

  const token = header.slice(7).trim();

  if (!token) {
    return res.status(401).json({
      error: "Ongeldig token.",
    });
  }

  try {
    const decoded = await auth.verifyIdToken(token, true);

    if (decoded.admin !== true) {
      return res.status(403).json({
        error: "Beheerderstoegang vereist.",
      });
    }

    req.user = { uid: decoded.uid };

    return next();
  } catch (error) {
    console.error("Admin authentication failed:", error.code);

    return res.status(401).json({
      error: "Ongeldige of verlopen sessie.",
    });
  }
}

module.exports = { requireAdmin };