"use strict";

const {
  initializeApp,
  applicationDefault,
  cert,
} = require("firebase-admin/app");

const { getAuth } = require("firebase-admin/auth");
const { getFirestore } = require("firebase-admin/firestore");

const isProduction = process.env.NODE_ENV === "production";
const PRODUCTION_PROJECT_ID = "zizzr-prod";

const projectId =
  process.env.GCLOUD_PROJECT || PRODUCTION_PROJECT_ID;

const usesEmulators = Boolean(
  process.env.FIREBASE_AUTH_EMULATOR_HOST ||
  process.env.FIRESTORE_EMULATOR_HOST
);

if (isProduction && usesEmulators) {
  throw new Error(
    "Firebase emulators mogen niet actief zijn in productie."
  );
}

let credential;

if (isProduction) {
  if (projectId !== PRODUCTION_PROJECT_ID) {
    throw new Error("Ongeldig Firebase-productieproject.");
  }

  const rawCredentials =
    process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  if (!rawCredentials) {
    throw new Error("Firebase-productiecredentials ontbreken.");
  }

  const serviceAccount = JSON.parse(rawCredentials);

  if (serviceAccount.project_id !== projectId) {
    throw new Error("Firebase service account project mismatch.");
  }

  credential = cert(serviceAccount);
} else {
  credential = applicationDefault();
}

initializeApp({
  credential,
  projectId,
});

const auth = getAuth();
const db = getFirestore();

console.log("[Firebase]", {
  projectId,
  environment: isProduction ? "production" : "development",
  emulators: usesEmulators,
});

module.exports = { auth, db };