
"use strict";

const { auth } = require("../firebase");

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";

  if (!header.startsWith("Bearer ")) {
    return res.status(401).json({
      error: "Authenticatie vereist",
    });
  }

  const token = header.slice(7).trim();

  if (!token) {
    return res.status(401).json({
      error: "Ongeldig token",
    });
  }

  try {
    const decodedToken = await auth.verifyIdToken(token);

    req.user = {
      uid: decodedToken.uid,
    };

    return next();
  } catch (error) {
    console.error("Token verification failed:", {
        code: error.code,
        message: error.message,
        projectId: process.env.GCLOUD_PROJECT,
        authEmulator: process.env.FIREBASE_AUTH_EMULATOR_HOST,
        firestoreEmulator: process.env.FIRESTORE_EMULATOR_HOST,
      });
      
    return res.status(401).json({
      error: "Ongeldig of verlopen token",
    });
  }
}

module.exports = { requireAuth };
