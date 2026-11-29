
"use strict";

const { initializeApp, applicationDefault } =
  require("firebase-admin/app");

const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");

initializeApp({
  credential: applicationDefault(),
  projectId: process.env.GCLOUD_PROJECT || "kingdontaxiservices",
});

const auth = getAuth();
const db = getFirestore();

module.exports = { auth, db };
