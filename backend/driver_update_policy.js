"use strict";

// One policy document, managed only by administrators via Firebase Console.
// Missing policy = rollout mode: old clients continue working.
const POLICY_COLLECTION = "appConfig";
const POLICY_DOCUMENT = "driverAndroid";
const MAX_BUILD = 2100000000;

const validBuild = (value) =>
  Number.isInteger(value) && value >= 0 && value <= MAX_BUILD;

function normalizePolicy(data) {
  if (data == null) return { minimumBuild: 0, latestBuild: 0, downloadUrl: "" };
  const { minimumBuild, latestBuild, downloadUrl } = data;
  if (!validBuild(minimumBuild) || !validBuild(latestBuild) ||
      minimumBuild > latestBuild) {
    throw new Error("Ongeldige chauffeur-updateconfiguratie.");
  }
  if (latestBuild > 0) {
    // Only accept a direct HTTPS release APK from Zizzr's own repository.
    if (typeof downloadUrl !== "string" ||
        !/^https:\/\/github\.com\/Thacode19\/taxi-app-flutter\/releases\/download\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\.apk$/.test(downloadUrl)) {
      throw new Error("Ongeldige APK-downloadlink.");
    }
  }
  return { minimumBuild, latestBuild, downloadUrl: downloadUrl || "" };
}

function needsUpdate(policy, build) {
  return policy.minimumBuild > 0 &&
    (!validBuild(build) || build < policy.minimumBuild);
}

module.exports = { POLICY_COLLECTION, POLICY_DOCUMENT, normalizePolicy, needsUpdate };
