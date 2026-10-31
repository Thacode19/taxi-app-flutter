
"use strict";

const {onCall, HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const {getFirestore} = require("firebase-admin/firestore");
const {initializeApp} = require("firebase-admin/app");
const {calculateFinalFare} = require("./fare_calculator");

initializeApp();

const db = getFirestore();

exports.completeRide = onCall(async (request) => {
  // Stap 1: Controleer of de gebruiker is ingelogd.
  if (!request.auth) {
    throw new HttpsError(
        "unauthenticated",
        "Je moet ingelogd zijn om een rit te voltooien.",
    );
  }

  // Stap 2: Controleer of een geldig rit-ID is meegestuurd.
  const rideId = request.data && request.data.rideId;

  if (typeof rideId !== "string" ||
      rideId.trim() === "" ||
      rideId.includes("/")) {
    throw new HttpsError(
        "invalid-argument",
        "Een geldig rideId is verplicht.",
    );
  }

  // Stap 3: Zoek de rit op in Firestore.
  const rideRef = db.collection("rides").doc(rideId);
  const rideSnap = await rideRef.get();

  if (!rideSnap.exists) {
    throw new HttpsError(
        "not-found",
        "Deze rit bestaat niet.",
    );
  }

  // Stap 4: Controleer of de rit aan deze chauffeur is toegewezen.
  const ride = rideSnap.data();

  if (ride.driverId !== request.auth.uid) {
    throw new HttpsError(
        "permission-denied",
        "Je bent niet de chauffeur van deze rit.",
    );
  }// Controleer of de chauffeur is goedgekeurd.
  const driverRef = db.collection("users").doc(request.auth.uid);
  const driverSnap = await driverRef.get();

  if (!driverSnap.exists) {
    throw new HttpsError(
        "permission-denied",
        "Chauffeursprofiel niet gevonden.",
    );
  }

  const driver = driverSnap.data();

  if (driver.role !== "driver" ||
    driver.verificationStatus !== "approved") {
    throw new HttpsError(
        "permission-denied",
        "Je bent nog niet goedgekeurd als chauffeur.",
    );
  }
  // Stap 5: Controleer of de rit daadwerkelijk is gestart.
  if (ride.status !== "started") {
    throw new HttpsError(
        "failed-precondition",
        "Alleen een gestarte rit kan worden voltooid.",
    );
  }

  // Stap 6: Bereken de ritprijs met onze geteste tariefmodule.
  // LET OP: deze waarden zijn voorlopig alleen geschikt voor lokale tests.
  const distanceKm = ride.liveDistanceKm;
  const waitSeconds = ride.totalWaitSeconds;

  if (!Number.isFinite(distanceKm) ||
    !Number.isFinite(waitSeconds) ||
    distanceKm < 0 ||
    waitSeconds < 0) {
    throw new HttpsError(
        "failed-precondition",
        "Ongeldige afstand of wachttijd.",
    );
  }

  const finalFare = calculateFinalFare(distanceKm, waitSeconds);

  logger.info("Berekende testprijs", {
    rideId,
    distanceKm,
    waitSeconds,
    finalFare,
  });
  logger.info("Rit gevonden voor chauffeur", {
    rideId,
    uid: request.auth.uid,
  });

  // Nog geen wijzigingen in Firestore!
  return {
    success: true,
    message: "Rit gevonden en chauffeur gecontroleerd.",
  };
});
