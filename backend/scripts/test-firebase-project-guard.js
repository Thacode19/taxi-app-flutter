"use strict";

// Exercise the bootstrap guard without contacting Firebase or needing credentials.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const code = fs.readFileSync(path.join(__dirname, "../firebase.js"), "utf8");

function initialize(env) {
  let options;
  const modules = {
    "firebase-admin/app": {
      initializeApp(config) { options = config; },
      applicationDefault() { return "adc"; },
      cert(account) { return { projectId: account.project_id }; },
    },
    "firebase-admin/auth": { getAuth() { return {}; } },
    "firebase-admin/firestore": { getFirestore() { return {}; } },
  };
  vm.runInNewContext(code, {
    process: { env },
    require(name) { return modules[name]; },
    module: { exports: {} },
    console: { log() {} },
  });
  return options;
}

const production = {
  NODE_ENV: "production",
  GCLOUD_PROJECT: "zizzr-prod",
  FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ project_id: "zizzr-prod" }),
};

assert.equal(initialize(production).projectId, "zizzr-prod");
assert.throws(() => initialize({
  ...production, GCLOUD_PROJECT: "kingdontaxiservices",
}), /Ongeldig Firebase-productieproject/);
assert.throws(() => initialize({
  ...production, FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ project_id: "kingdontaxiservices" }),
}), /project mismatch/);
assert.throws(() => initialize({
  ...production, FIREBASE_SERVICE_ACCOUNT_JSON: "",
}), /credentials ontbreken/);
assert.throws(() => initialize({
  ...production, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8085",
}), /emulators mogen niet actief zijn/);
assert.equal(initialize({
  NODE_ENV: "development",
  GCLOUD_PROJECT: "demo-taxi-security",
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
  FIRESTORE_EMULATOR_HOST: "127.0.0.1:8085",
}).projectId, "demo-taxi-security");
console.log("6 Firebase project guard checks passed (mocked SDK, no network).");
