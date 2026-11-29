
"use strict";

const {onCall, HttpsError} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const {getFirestore, FieldValue} = require("firebase-admin/firestore");
const {initializeApp} = require("firebase-admin/app");
const {calculateFinalFare} = require("./fare_calculator");
const {validateGpsMovement} = require("./gps_calculator");

initializeApp();

const db = getFirestore();

// ======================================================
// CLOUD FUNCTION 1: COMPLETE RIDE
// ======================================================

exports.completeRide = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError(
        "unauthenticated",
        "Je moet ingelogd zijn om een rit te voltooien.",
    );
  }

  const rideId = request.data && request.data.rideId;

  if (typeof rideId !== "string" ||
      rideId.trim() === "" ||
      rideId.includes("/")) {
    throw new HttpsError(
        "invalid-argument",
        "Een geldig rideId is verplicht.",
    );
  }

  const rideRef = db.collection("rides").doc(rideId);
  const driverRef = db.collection("users").doc(request.auth.uid);

  const result = await db.runTransaction(async (transaction) => {
    const rideSnap = await transaction.get(rideRef);
    const driverSnap = await transaction.get(driverRef);

    if (!rideSnap.exists) {
      throw new HttpsError("not-found", "Deze rit bestaat niet.");
    }

    if (!driverSnap.exists) {
      throw new HttpsError(
          "permission-denied",
          "Chauffeursprofiel niet gevonden.",
      );
    }

    const ride = rideSnap.data();
    const driver = driverSnap.data();

    if (ride.driverId !== request.auth.uid) {
      throw new HttpsError(
          "permission-denied",
          "Je bent niet de chauffeur van deze rit.",
      );
    }

    if (driver.role !== "driver" ||
        driver.verificationStatus !== "approved") {
      throw new HttpsError(
          "permission-denied",
          "Je bent niet goedgekeurd als chauffeur.",
      );
    }

    if (ride.status !== "started") {
      throw new HttpsError(
          "failed-precondition",
          "Alleen een gestarte rit kan worden afgerond.",
      );
    }

    if (ride.isWaiting === true) {
      throw new HttpsError(
          "failed-precondition",
          "Stop eerst de wachtklok.",
      );
    }

    const distanceKm = ride.liveDistanceKm == null ?
  0 :
  ride.liveDistanceKm;
    const waitSeconds = ride.totalWaitSeconds == null ?
  0 :
  ride.totalWaitSeconds;
    if (!Number.isFinite(distanceKm) ||
        !Number.isFinite(waitSeconds) ||
        distanceKm < 0 ||
        waitSeconds < 0) {
      throw new HttpsError(
          "failed-precondition",
          "Ongeldige afstand of wachttijd.",
      );
    }

    const finalFare = calculateFinalFare(
        distanceKm,
        waitSeconds,
    );

    logger.info("Ritprijs binnen transactie berekend", {
      rideId,
      distanceKm,
      waitSeconds,
      finalFare,
    });

    transaction.update(rideRef, {
      status: "completed",
      finalPrice: finalFare,
      isWaiting: false,
      currentWaitStartedAt: null,
      lastGpsPoint: FieldValue.delete(),
      completedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    transaction.update(driverRef, {
      earnings: FieldValue.increment(finalFare),
    });

    return {
      success: true,
      message: "Rit succesvol afgerond.",
      finalPrice: finalFare,
    };
  });

  return result;
});

// ======================================================
// CLOUD FUNCTION 2: TOGGLE RIDE WAIT
// ======================================================

exports.toggleRideWait = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError(
        "unauthenticated",
        "Je moet ingelogd zijn.",
    );
  }

  const rideId = request.data && request.data.rideId;
  const action = request.data && request.data.action;

  if (typeof rideId !== "string" ||
      rideId.trim() === "" ||
      rideId.includes("/")) {
    throw new HttpsError(
        "invalid-argument",
        "Ongeldig rit-ID.",
    );
  }

  if (action !== "start" && action !== "stop") {
    throw new HttpsError(
        "invalid-argument",
        "Actie moet start of stop zijn.",
    );
  }

  const rideRef = db.collection("rides").doc(rideId);
  const driverRef = db.collection("users").doc(request.auth.uid);

  return db.runTransaction(async (transaction) => {
    const rideSnap = await transaction.get(rideRef);
    const driverSnap = await transaction.get(driverRef);

    if (!rideSnap.exists) {
      throw new HttpsError("not-found", "Rit niet gevonden.");
    }

    if (!driverSnap.exists) {
      throw new HttpsError(
          "permission-denied",
          "Chauffeursprofiel niet gevonden.",
      );
    }

    const ride = rideSnap.data();
    const driver = driverSnap.data();

    if (ride.driverId !== request.auth.uid ||
        driver.role !== "driver" ||
        driver.verificationStatus !== "approved") {
      throw new HttpsError(
          "permission-denied",
          "Je mag deze rit niet wijzigen.",
      );
    }

    if (ride.status !== "started") {
      throw new HttpsError(
          "failed-precondition",
          "De rit moet gestart zijn.",
      );
    }

    const now = new Date();
    const isWaiting = ride.isWaiting === true;

    if (action === "start") {
      if (isWaiting) {
        throw new HttpsError(
            "failed-precondition",
            "De wachtklok is al gestart.",
        );
      }

      transaction.update(rideRef, {
        isWaiting: true,
        currentWaitStartedAt: now,
        lastGpsPoint: FieldValue.delete(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      return {
        success: true,
        isWaiting: true,
      };
    }

    if (!isWaiting) {
      throw new HttpsError(
          "failed-precondition",
          "De wachtklok is niet actief.",
      );
    }

    const startedAt = ride.currentWaitStartedAt;

    if (!startedAt ||
        typeof startedAt.toMillis !== "function") {
      throw new HttpsError(
          "failed-precondition",
          "Starttijd van wachtperiode ontbreekt.",
      );
    }

    const existingTotal =
        ride.totalWaitSeconds == null ?
        0 :
        ride.totalWaitSeconds;

    if (!Number.isFinite(existingTotal) ||
        existingTotal < 0) {
      throw new HttpsError(
          "failed-precondition",
          "Ongeldige opgeslagen wachttijd.",
      );
    }

    const elapsedSeconds = Math.max(
        0,
        Math.floor(
            (now.getTime() - startedAt.toMillis()) / 1000,
        ),
    );

    const totalWaitSeconds = existingTotal + elapsedSeconds;

    transaction.update(rideRef, {
      isWaiting: false,
      currentWaitStartedAt: null,
      totalWaitSeconds,
      lastGpsPoint: FieldValue.delete(),
      updatedAt: FieldValue.serverTimestamp(),
    });

    return {
      success: true,
      isWaiting: false,
      totalWaitSeconds,
    };
  });
});

// ======================================================
// CLOUD FUNCTION 3: UPDATE RIDE LOCATION
// ======================================================

exports.updateRideLocation = onCall(async (request) => {
  if (!request.auth) {
    throw new HttpsError(
        "unauthenticated",
        "Je moet ingelogd zijn.",
    );
  }

  const rideId = request.data && request.data.rideId;
  const latitude = request.data && request.data.latitude;
  const longitude = request.data && request.data.longitude;
  const accuracy = request.data && request.data.accuracy;

  if (
    typeof latitude !== "number" ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90 ||
    typeof longitude !== "number" ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new HttpsError(
        "invalid-argument",
        "Ongeldige GPS-coordinaten.",
    );
  }

  if (
    typeof accuracy !== "number" ||
    !Number.isFinite(accuracy) ||
    accuracy < 0 ||
    accuracy > 30
  ) {
    throw new HttpsError(
        "invalid-argument",
        "GPS-nauwkeurigheid moet tussen 0 en 30 meter liggen.",
    );
  }

  if (typeof rideId !== "string" ||
      rideId.trim() === "" ||
      rideId.includes("/")) {
    throw new HttpsError(
        "invalid-argument",
        "Een geldig rideId is verplicht.",
    );
  }

  const rideRef = db.collection("rides").doc(rideId);
  const driverRef = db.collection("users").doc(request.auth.uid);

  return db.runTransaction(async (transaction) => {
    const rideSnap = await transaction.get(rideRef);
    const driverSnap = await transaction.get(driverRef);

    if (!rideSnap.exists) {
      throw new HttpsError("not-found", "Rit niet gevonden.");
    }

    if (!driverSnap.exists) {
      throw new HttpsError(
          "permission-denied",
          "Chauffeursprofiel niet gevonden.",
      );
    }

    const ride = rideSnap.data();
    const driver = driverSnap.data();

    // Alleen de toegewezen, goedgekeurde chauffeur.
    if (ride.driverId !== request.auth.uid ||
        driver.role !== "driver" ||
        driver.verificationStatus !== "approved") {
      throw new HttpsError(
          "permission-denied",
          "Je mag deze rit niet bijwerken.",
      );
    }

    // Live tracking vóór de ritstart.
    // Deze GPS-punten tellen niet mee als betaalde afstand.
    if (ride.status === "accepted" || ride.status === "arrived") {
      transaction.update(rideRef, {
        driverLocation: {
          lat: latitude,
          lng: longitude,
        },
      });

      return {
        success: true,
        message: "Live chauffeurpositie bijgewerkt.",
        segmentDistanceKm: 0,
        distanceKm: ride.liveDistanceKm ?? 0,
      };
    }

    // Afstand berekenen uitsluitend tijdens gestarte ritten.
    if (ride.status !== "started") {
      throw new HttpsError(
          "failed-precondition",
          "De rit moet gestart zijn.",
      );
    }

    // Tijdens wachttijd blijft de chauffeur zichtbaar,
    // maar worden geen gereden kilometers toegevoegd.
    if (ride.isWaiting === true) {
      transaction.update(rideRef, {
        driverLocation: {
          lat: latitude,
          lng: longitude,
        },
      });

      return {
        success: true,
        message: "Live GPS bijgewerkt tijdens wachttijd.",
        segmentDistanceKm: 0,
        distanceKm: ride.liveDistanceKm ?? 0,
      };
    }

    // Eerste GPS-punt: nog geen afstand toevoegen.
    // Eerste GPS-punt: nog geen afstand toevoegen.
    if (!ride.lastGpsPoint) {
      transaction.update(rideRef, {
        // Alleen initialiseren als de waarde ontbreekt.
        ...(ride.liveDistanceKm == null ?
      {liveDistanceKm: 0} :
      {}),

        lastGpsPoint: {
          latitude,
          longitude,
          accuracy,
          recordedAt: FieldValue.serverTimestamp(),
        },
        driverLocation: {
          lat: latitude,
          lng: longitude,
        },
      });

      return {
        success: true,
        message: "Eerste GPS-punt geregistreerd.",
        distanceKm: ride.liveDistanceKm ?? 0,
      };
    }


    const now = new Date();
    const previousGps = ride.lastGpsPoint;

    if (!previousGps.recordedAt ||
        typeof previousGps.recordedAt.toDate !== "function") {
      throw new HttpsError(
          "failed-precondition",
          "Vorig GPS-tijdstip ontbreekt.",
      );
    }

    const elapsedSeconds =
        (now.getTime() - previousGps.recordedAt.toDate().getTime()) / 1000;

    const previous = {
      lat: previousGps.latitude,
      lng: previousGps.longitude,
      accuracy: previousGps.accuracy,
    };

    const current = {
      lat: latitude,
      lng: longitude,
      accuracy,
    };

    const movement = validateGpsMovement(
        previous,
        current,
        elapsedSeconds,
    );
    // Herstel GPS-tracking na een lange onderbreking.
    // De afstand tijdens de onderbreking wordt niet meegerekend.
    if (movement.reason === "gps-interval-too-long") {
      const currentDistance = ride.liveDistanceKm ?? 0;

      if (!Number.isFinite(currentDistance) || currentDistance < 0) {
        throw new HttpsError(
            "failed-precondition",
            "Ongeldige opgeslagen kilometerstand.",
        );
      }

      transaction.update(rideRef, {
        lastGpsPoint: {
          latitude,
          longitude,
          accuracy,
          recordedAt: now,
        },
        driverLocation: {
          lat: latitude,
          lng: longitude,
        },
      });

      return {
        success: true,
        message: "GPS-tracking hersteld na onderbreking.",
        segmentDistanceKm: 0,
        distanceKm: currentDistance,
      };
    }
    if (!movement.valid) {
      throw new HttpsError(
          "invalid-argument",
          `GPS-verplaatsing geweigerd: ${movement.reason}`,
      );
    }

    if (movement.reason === "gps-noise-ignored") {
      return {
        success: true,
        message: "Kleine GPS-verplaatsing genegeerd.",
        segmentDistanceKm: 0,
        distanceKm: ride.liveDistanceKm ?? 0,
      };
    }

    const previousDistance = ride.liveDistanceKm ?? 0;

    if (!Number.isFinite(previousDistance) || previousDistance < 0) {
      throw new HttpsError(
          "failed-precondition",
          "Ongeldige opgeslagen kilometerstand.",
      );
    }

    const newDistance = previousDistance + movement.distanceKm;

    transaction.update(rideRef, {
      lastGpsPoint: {
        latitude,
        longitude,
        accuracy,
        recordedAt: now,
      },
      driverLocation: {
        lat: latitude,
        lng: longitude,
      },
      liveDistanceKm: newDistance,
    });

    return {
      success: true,
      message: "GPS-afstand bijgewerkt.",
      segmentDistanceKm: movement.distanceKm,
      distanceKm: newDistance,
    };
  });
});
// ======================================================
// CLOUD FUNCTION 4: SUBMIT RIDE RATING
// ======================================================

// ======================================================
// CLOUD FUNCTION 4: SUBMIT RIDE RATING
// ======================================================


exports.submitRideRating = onCall(async (request) => {
  // 1. Authenticatie controleren.
  if (!request.auth) {
    throw new HttpsError(
        "unauthenticated",
        "Je moet ingelogd zijn om een beoordeling te geven.",
    );
  }

  // 2. Invoer controleren.
  const rideId = request.data?.rideId;
  const stars = request.data?.stars;

  if (typeof rideId !== "string" || !rideId.trim()) {
    throw new HttpsError(
        "invalid-argument",
        "Ongeldig ritnummer.",
    );
  }

  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    throw new HttpsError(
        "invalid-argument",
        "De beoordeling moet een geheel getal van 1 t/m 5 zijn.",
    );
  }

  const db = getFirestore();
  const rideRef = db.collection("rides").doc(rideId);

  // 3. Alle ritcontroles binnen één transactie.
  return db.runTransaction(async (transaction) => {
    const rideSnap = await transaction.get(rideRef);

    if (!rideSnap.exists) {
      throw new HttpsError(
          "not-found",
          "Deze rit bestaat niet.",
      );
    }

    const ride = rideSnap.data();

    if (ride.passengerId !== request.auth.uid) {
      throw new HttpsError(
          "permission-denied",
          "Je mag deze rit niet beoordelen.",
      );
    }

    if (ride.status !== "completed") {
      throw new HttpsError(
          "failed-precondition",
          "Je kunt alleen een voltooide rit beoordelen.",
      );
    }

    if (ride.rating !== undefined && ride.rating !== null) {
      throw new HttpsError(
          "already-exists",
          "Deze rit is al beoordeeld.",
      );
    }


    // 8. Controleer of de rit een geldige chauffeur heeft.
    const driverId = ride.driverId;

    if (typeof driverId !== "string" || !driverId.trim()) {
      throw new HttpsError(
          "failed-precondition",
          "Deze rit heeft geen geldige chauffeur.",
      );
    }

    const driverRef = db.collection("users").doc(driverId);
    const driverSnap = await transaction.get(driverRef);

    if (!driverSnap.exists || driverSnap.data().role !== "driver") {
      throw new HttpsError(
          "failed-precondition",
          "Het chauffeurprofiel is niet geldig.",
      );
    }

    // 9. Controleer de optionele opmerking.
    const comment = request.data?.comment ?? "";

    if (typeof comment !== "string" || comment.length > 500) {
      throw new HttpsError(
          "invalid-argument",
          "De opmerking mag maximaal 500 tekens bevatten.",
      );
    }

    // 10. Sla de beoordeling op bij de rit.
    transaction.update(rideRef, {
      rating: stars,
      comment: comment.trim(),
      ratedAt: FieldValue.serverTimestamp(),
    });

    // 11. Werk de chauffeurstatistieken bij.
    transaction.update(driverRef, {
      ratingSum: FieldValue.increment(stars),
      ratingCount: FieldValue.increment(1),
    });

    return {success: true};
  });
});


