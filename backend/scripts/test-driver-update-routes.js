"use strict";

// Exercise the real route handlers with an isolated mocked Firestore.
// No Firebase connection, credentials, or production writes are used.
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const handlers = {};
const driver = { role: "driver", verificationStatus: "approved", isActive: true, isOnline: true };
const ride = { status: "searching", driverId: null };
const refs = new Map();
const snap = (data) => ({ exists: data != null, data: () => data });
const ref = (name) => { if (!refs.has(name)) refs.set(name, { name }); return refs.get(name); };
const policyRef = ref("appConfig/driverAndroid");
const driverRef = ref("users/driver");
const rideRef = ref("rides/ride");
let policy;
let writes = [];
const db = {
  collection(name) {
    return {
      doc: (id) => ref(name + "/" + id),
      where() { return this; },
      limit() { return ref("active-query"); },
    };
  },
  runTransaction: async (fn) => fn({
    get: async (r) => r === policyRef ? snap(policy)
      : r === driverRef ? snap(driver)
      : r === rideRef ? snap(ride)
      : { empty: true },
    update: (r, data) => { writes.push({ r, data }); },
  }),
};
const router = { post(route, _auth, fn) { handlers[route] = fn; } };
const modules = {
  "express": { Router: () => router },
  "firebase-admin/firestore": { FieldValue: { serverTimestamp: () => "timestamp" } },
  "../route_service": {},
  "../firebase": { db },
  "../middleware/auth": {},
  "../fare_calculator": {},
  "../gps_calculator": {},
  "../driver_update_policy": require("../driver_update_policy"),
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../routes/rides.js"), "utf8"), {
  require: (name) => modules[name],
  module: { exports: {} }, console,
});
async function call(route, body) {
  writes = [];
  const response = { code: 200, status(n) { this.code = n; return this; }, json(data) { this.data = data; return this; } };
  await handlers[route]({ user: { uid: "driver" }, body }, response);
  return response.code;
}

(async () => {
  assert.equal(await call("/driver-availability", { isOnline: true }), 200);
  assert.equal(writes.length, 1);
  const url = "https://github.com/Thacode19/taxi-app-flutter/releases/download/v1.0.1/zizzr-driver.apk";
  policy = { minimumBuild: 3, latestBuild: 3, downloadUrl: url };
  assert.equal(await call("/driver-availability", { isOnline: true, appBuild: 2 }), 426);
  assert.equal(writes.length, 0);
  assert.equal(await call("/driver-availability", { isOnline: true, appBuild: 3 }), 200);
  assert.equal(await call("/driver-availability", { isOnline: false, appBuild: 2 }), 200);
  assert.equal(await call("/accept", { rideId: "ride" }), 426);
  assert.equal(writes.length, 0);
  assert.equal(await call("/accept", { rideId: "ride", appBuild: 2 }), 426);
  assert.equal(await call("/accept", { rideId: "ride", appBuild: 3 }), 200);
  assert.equal(writes.length, 2);
  ride.status = "accepted";
  ride.driverId = "driver";
  assert.equal(await call("/accept", { rideId: "ride", appBuild: 2 }), 200);
  assert.equal(writes.length, 0);
  console.log("Driver availability and accept route checks passed (mocked Firestore).");
})().catch((err) => { console.error(err); process.exitCode = 1; });
