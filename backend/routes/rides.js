"use strict";

const express = require("express");
const { FieldValue, GeoPoint } = require("firebase-admin/firestore");
const { calculateRouteDistance } = require("../route_service");
const { db } = require("../firebase");
const { requireAuth } = require("../middleware/auth");

const {
  calculateTripFare,
  calculateFinalFare,
  calculateWaitCost,
  getCurrentPricing,
  getRidePricing,
} = require("../fare_calculator");

const { validateGpsMovement } = require("../gps_calculator");

const {
  POLICY_COLLECTION, POLICY_DOCUMENT, normalizePolicy, needsUpdate,
} = require("../driver_update_policy");
const router = express.Router();
const driverPolicyRef = db.collection(POLICY_COLLECTION).doc(POLICY_DOCUMENT);
const updateRequiredMessage = "Update Zizzr voordat je online gaat of een nieuwe rit accepteert.";
const MAX_LOCATION_AGE_SECONDS = 30;

class RideError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const ACTIVE_RIDE_STATUSES = [
    "searching",
    "accepted",
    "arrived",
    "started",
  ];

  function isValidCoordinate(point) {
    return (
      point &&
      Number.isFinite(point.latitude) &&
      Number.isFinite(point.longitude) &&
      point.latitude >= -90 &&
      point.latitude <= 90 &&
      point.longitude >= -180 &&
      point.longitude <= 180
    );
  }

  function isValidRideId(rideId) {
    return (
      typeof rideId === "string" &&
      rideId.trim().length > 0 &&
      !rideId.includes("/")
    );
  }

  async function getRideParticipants(tx, ride) {
    const ids = [...new Set(
      [ride.passengerId, ride.driverId].filter(isValidRideId)
    )];

    return Promise.all(
      ids.map((id) => tx.get(db.collection("users").doc(id)))
    );
  }

  function clearActiveRide(tx, participants, rideId) {
    for (const participant of participants) {
      if (
        participant.exists &&
        participant.data().activeRideId === rideId
      ) {
        tx.update(participant.ref, {
          activeRideId: null,
        });
      }
    }
  }

router.post("/complete", requireAuth, async (req, res) => {
  const rideId = req.body?.rideId;
  const driverId = req.user.uid;

  if (
    typeof rideId !== "string" ||
    !rideId.trim() ||
    rideId.includes("/")
  ) {
    return res.status(400).json({
      error: "Een geldig rideId is verplicht.",
    });
  }

  try {
    const rideRef = db.collection("rides").doc(rideId);
    const driverRef = db.collection("users").doc(driverId);

    const result = await db.runTransaction(async (tx) => {
      const rideSnap = await tx.get(rideRef);
      const driverSnap = await tx.get(driverRef);

      if (!rideSnap.exists) {
        throw new RideError(404, "Deze rit bestaat niet.");
      }

      if (!driverSnap.exists) {
        throw new RideError(403, "Chauffeursprofiel niet gevonden.");
      }

      const ride = rideSnap.data();
      const driver = driverSnap.data();

      if (ride.driverId !== driverId) {
        throw new RideError(403, "Je bent niet de chauffeur van deze rit.");
      }

      if (
        driver.role !== "driver" ||
        driver.verificationStatus !== "approved" ||
driver.isActive !== true
      ) {
        throw new RideError(403, "Je bent niet goedgekeurd als chauffeur.");
      }

      if (ride.status !== "started") {
        throw new RideError(409, "Alleen een gestarte rit kan worden afgerond.");
      }

      if (ride.isWaiting === true) {
        throw new RideError(409, "Stop eerst de wachtklok.");
      }

      const distanceKm = ride.liveDistanceKm ?? 0;
      const waitSeconds = ride.totalWaitSeconds ?? 0;

      if (
        !Number.isFinite(distanceKm) ||
        !Number.isFinite(waitSeconds) ||
        distanceKm < 0 ||
        waitSeconds < 0
      ) {
        throw new RideError(409, "Ongeldige afstand of wachttijd.");
      }
      const participants = await getRideParticipants(tx, ride);
      const finalFare = calculateFinalFare(distanceKm, waitSeconds, getRidePricing(ride));
      const waitCost =
  Math.round(calculateWaitCost(waitSeconds, getRidePricing(ride)) * 100) / 100;

      tx.update(rideRef, {
        status: "completed",
        finalPrice: finalFare,
        isWaiting: false,
        currentWaitStartedAt: null,
        lastGpsPoint: FieldValue.delete(),
        completedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        waitCost,
      });

      tx.update(driverRef, {
        earnings: FieldValue.increment(finalFare),
      });
      clearActiveRide(tx, participants, rideId);

      return {
        success: true,
        message: "Rit succesvol afgerond.",
        finalPrice: finalFare,
      };
    });

    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof RideError) {
      return res.status(error.status).json({
        error: error.message,
      });
    }

    console.error("completeRide failed:", error);
    return res.status(500).json({
      error: "Ritafronding mislukt.",
    });
  }
});


router.post("/wait", requireAuth, async (req, res) => {
    const { rideId, action } = req.body || {};
    const driverId = req.user.uid;

    if (
      typeof rideId !== "string" ||
      !rideId.trim() ||
      rideId.includes("/")
    ) {
      return res.status(400).json({ error: "Ongeldig rit-ID." });
    }

    if (action !== "start" && action !== "stop") {
      return res.status(400).json({
        error: "Actie moet start of stop zijn.",
      });
    }

    try {
      const rideRef = db.collection("rides").doc(rideId);
      const driverRef = db.collection("users").doc(driverId);

      const result = await db.runTransaction(async (tx) => {
        const rideSnap = await tx.get(rideRef);
        const driverSnap = await tx.get(driverRef);

        if (!rideSnap.exists) {
          throw new RideError(404, "Rit niet gevonden.");
        }

        if (!driverSnap.exists) {
          throw new RideError(403, "Chauffeursprofiel niet gevonden.");
        }

        const ride = rideSnap.data();
        const driver = driverSnap.data();

        if (
          ride.driverId !== driverId ||
          driver.role !== "driver" ||
          driver.verificationStatus !== "approved" ||
driver.isActive !== true
        ) {
          throw new RideError(403, "Je mag deze rit niet wijzigen.");
        }

        if (ride.status !== "started") {
          throw new RideError(409, "De rit moet gestart zijn.");
        }

        const now = new Date();

        if (action === "start") {
          if (ride.isWaiting === true) {
            throw new RideError(409, "De wachtklok is al gestart.");
          }

          tx.update(rideRef, {
            isWaiting: true,
            currentWaitStartedAt: now,
            lastGpsPoint: FieldValue.delete(),
            updatedAt: FieldValue.serverTimestamp(),
          });

          return { success: true, isWaiting: true };
        }

        if (ride.isWaiting !== true) {
          throw new RideError(409, "De wachtklok is niet actief.");
        }

        const startedAt = ride.currentWaitStartedAt;

        if (!startedAt || typeof startedAt.toMillis !== "function") {
          throw new RideError(409, "Starttijd van wachtperiode ontbreekt.");
        }

        const existingTotal = ride.totalWaitSeconds ?? 0;

        if (!Number.isFinite(existingTotal) || existingTotal < 0) {
          throw new RideError(409, "Ongeldige opgeslagen wachttijd.");
        }

        const elapsedSeconds = Math.max(
          0,
          Math.floor((now.getTime() - startedAt.toMillis()) / 1000)
        );

        const totalWaitSeconds = existingTotal + elapsedSeconds;

        tx.update(rideRef, {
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

      return res.status(200).json(result);
    } catch (error) {
      if (error instanceof RideError) {
        return res.status(error.status).json({
          error: error.message,
        });
      }

      console.error("toggleRideWait failed:", error);

      return res.status(500).json({
        error: "Wachttijd verwerken mislukt.",
      });
    }
  });


router.post("/rating", requireAuth, async (req, res) => {
    const { rideId, stars, comment = "" } = req.body || {};
    const passengerId = req.user.uid;

    if (
      typeof rideId !== "string" ||
      !rideId.trim() ||
      rideId.includes("/")
    ) {
      return res.status(400).json({ error: "Ongeldig ritnummer." });
    }

    if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
      return res.status(400).json({
        error: "De beoordeling moet van 1 t/m 5 zijn.",
      });
    }

    if (typeof comment !== "string" || comment.length > 500) {
      return res.status(400).json({
        error: "De opmerking mag maximaal 500 tekens bevatten.",
      });
    }

    try {
      const rideRef = db.collection("rides").doc(rideId);

      const result = await db.runTransaction(async (tx) => {
        const rideSnap = await tx.get(rideRef);

        if (!rideSnap.exists) {
          throw new RideError(404, "Deze rit bestaat niet.");
        }

        const ride = rideSnap.data();

        if (ride.passengerId !== passengerId) {
          throw new RideError(403, "Je mag deze rit niet beoordelen.");
        }

        if (ride.status !== "completed") {
          throw new RideError(
            409,
            "Je kunt alleen een voltooide rit beoordelen."
          );
        }

        if (ride.rating !== undefined && ride.rating !== null) {
          throw new RideError(409, "Deze rit is al beoordeeld.");
        }

        const driverId = ride.driverId;

        if (
          typeof driverId !== "string" ||
          !driverId.trim() ||
          driverId.includes("/")
        ) {
          throw new RideError(409, "Deze rit heeft geen geldige chauffeur.");
        }

        const driverRef = db.collection("users").doc(driverId);
        const driverSnap = await tx.get(driverRef);

        if (!driverSnap.exists || driverSnap.data().role !== "driver") {
          throw new RideError(409, "Het chauffeurprofiel is niet geldig.");
        }

        tx.update(rideRef, {
          rating: stars,
          comment: comment.trim(),
          ratedAt: FieldValue.serverTimestamp(),
        });

        tx.update(driverRef, {
          ratingSum: FieldValue.increment(stars),
          ratingCount: FieldValue.increment(1),
        });

        return { success: true };
      });

      return res.status(200).json(result);
    } catch (error) {
      if (error instanceof RideError) {
        return res.status(error.status).json({
          error: error.message,
        });
      }

      console.error("submitRideRating failed:", error);

      return res.status(500).json({
        error: "Beoordeling opslaan mislukt.",
      });
    }
  });

  // ======================================================
// GPS LOCATION UPDATE
// ======================================================

router.post("/location", requireAuth, async (req, res) => {
    const { rideId, latitude, longitude, accuracy } = req.body ?? {};

    if (
      typeof rideId !== "string" ||
      !rideId.trim() ||
      rideId.includes("/")
    ) {
      return res.status(400).json({
        error: "Een geldig rideId is verplicht.",
      });
    }

    if (
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180
    ) {
      return res.status(400).json({
        error: "Ongeldige GPS-coordinaten.",
      });
    }

    if (
      !Number.isFinite(accuracy) ||
      accuracy < 0 ||
      accuracy > 30
    ) {
      return res.status(400).json({
        error: "GPS-nauwkeurigheid moet tussen 0 en 30 meter liggen.",
      });
    }

    const rideRef = db.collection("rides").doc(rideId);
    const driverRef = db.collection("users").doc(req.user.uid);

    try {
      const result = await db.runTransaction(async (transaction) => {
        const rideSnap = await transaction.get(rideRef);
        const driverSnap = await transaction.get(driverRef);

        if (!rideSnap.exists) {
          throw new RideError(404, "Rit niet gevonden.");
        }

        if (!driverSnap.exists) {
          throw new RideError(403, "Chauffeursprofiel niet gevonden.");
        }

        const ride = rideSnap.data();
        const driver = driverSnap.data();

        // Alleen de toegewezen, goedgekeurde chauffeur.
        if (
          ride.driverId !== req.user.uid ||
          driver.role !== "driver" ||
          driver.verificationStatus !== "approved" ||
          driver.isActive !== true
        ) {
          throw new RideError(403, "Je mag deze rit niet bijwerken.");
        }

        const driverLocation = {
          lat: latitude,
          lng: longitude,
        };

        const currentDistance = ride.liveDistanceKm ?? 0;

        if (
          !Number.isFinite(currentDistance) ||
          currentDistance < 0
        ) {
          throw new RideError(409, "Ongeldige opgeslagen kilometerstand.");
        }

        // Live tracking voordat de rit gestart is.
        if (
          ride.status === "accepted" ||
          ride.status === "arrived"
        ) {
          transaction.update(rideRef, {
            driverLocation,
            driverLocationUpdatedAt: FieldValue.serverTimestamp(),
updatedAt: FieldValue.serverTimestamp(),
          });

          return {
            success: true,
            message: "Live chauffeurpositie bijgewerkt.",
            segmentDistanceKm: 0,
            distanceKm: currentDistance,
          };
        }

        if (ride.status !== "started") {
          throw new RideError(409, "De rit moet gestart zijn.");
        }

        // Tijdens wachttijd geen kilometers toevoegen.
        if (ride.isWaiting === true) {
          transaction.update(rideRef, {
            driverLocation,
            driverLocationUpdatedAt: FieldValue.serverTimestamp(),
updatedAt: FieldValue.serverTimestamp(),
          });

          return {
            success: true,
            message: "Live GPS bijgewerkt tijdens wachttijd.",
            segmentDistanceKm: 0,
            distanceKm: currentDistance,
          };
        }

        const newGpsPoint = {
          latitude,
          longitude,
          accuracy,
          recordedAt: FieldValue.serverTimestamp(),
        };

        // Eerste GPS-punt na ritstart.
        if (!ride.lastGpsPoint) {
          transaction.update(rideRef, {
            liveDistanceKm: currentDistance,
            lastGpsPoint: newGpsPoint,
            driverLocation,
            driverLocationUpdatedAt: FieldValue.serverTimestamp(),
updatedAt: FieldValue.serverTimestamp(),
          });

          return {
            success: true,
            message: "Eerste GPS-punt geregistreerd.",
            segmentDistanceKm: 0,
            distanceKm: currentDistance,
          };
        }

        const previousGps = ride.lastGpsPoint;

        if (
          !previousGps.recordedAt ||
          typeof previousGps.recordedAt.toMillis !== "function"
        ) {
          throw new RideError(409, "Vorig GPS-tijdstip ontbreekt.");
        }

        const elapsedSeconds =
          (Date.now() - previousGps.recordedAt.toMillis()) / 1000;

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
          elapsedSeconds
        );

        // Herstellen na een lange GPS-onderbreking.
        if (movement.reason === "gps-interval-too-long") {
          transaction.update(rideRef, {
            lastGpsPoint: newGpsPoint,
            driverLocation,
            driverLocationUpdatedAt: FieldValue.serverTimestamp(),
updatedAt: FieldValue.serverTimestamp(),
          });

          return {
            success: true,
            message: "GPS-tracking hersteld na onderbreking.",
            segmentDistanceKm: 0,
            distanceKm: currentDistance,
          };
        }

        // Ongeldige of onrealistische verplaatsingen weigeren.
        if (!movement.valid) {
          throw new RideError(
            400,
            `GPS-verplaatsing geweigerd: ${movement.reason}`
          );
        }

        // Kleine GPS-verplaatsingen niet meetellen.
        if (movement.reason === "gps-noise-ignored") {
            transaction.update(rideRef, {
              driverLocation,
              driverLocationUpdatedAt: FieldValue.serverTimestamp(),
              updatedAt: FieldValue.serverTimestamp(),
            });

            return {
              success: true,
              message: "Kleine GPS-verplaatsing genegeerd.",
              segmentDistanceKm: 0,
              distanceKm: currentDistance,
            };
          }

        const newDistance = currentDistance + movement.distanceKm;

        transaction.update(rideRef, {
          lastGpsPoint: newGpsPoint,
          driverLocation,
          liveDistanceKm: newDistance,
          driverLocationUpdatedAt: FieldValue.serverTimestamp(),
updatedAt: FieldValue.serverTimestamp(),
        });

        return {
          success: true,
          message: "GPS-afstand bijgewerkt.",
          segmentDistanceKm: movement.distanceKm,
          distanceKm: newDistance,
        };
      });

      return res.status(200).json(result);
    } catch (error) {
      if (error instanceof RideError) {
        return res.status(error.status).json({
          error: error.message,
        });
      }

      console.error("GPS location error:", error);

      return res.status(500).json({
        error: "GPS-locatie bijwerken mislukt.",
      });
    }
  });
// ======================================================
// SECURE RIDE STATUS TRANSITIONS
// ======================================================

router.post("/status", requireAuth, async (req, res) => {
    const { rideId, action } = req.body ?? {};

    if (
      typeof rideId !== "string" ||
      !rideId.trim() ||
      rideId.includes("/")
    ) {
      return res.status(400).json({
        error: "Ongeldige rideId.",
      });
    }

    if (!["arrive", "start"].includes(action)) {
      return res.status(400).json({
        error: "Ongeldige ritactie.",
      });
    }

    const rideRef = db.collection("rides").doc(rideId);
    const driverRef = db.collection("users").doc(req.user.uid);

    try {
      const result = await db.runTransaction(async (transaction) => {
        const rideSnap = await transaction.get(rideRef);
        const driverSnap = await transaction.get(driverRef);

        if (!rideSnap.exists) {
          throw new RideError(404, "Rit niet gevonden.");
        }

        if (!driverSnap.exists) {
          throw new RideError(403, "Chauffeur niet gevonden.");
        }

        const ride = rideSnap.data();
        const driver = driverSnap.data();

        if (
          ride.driverId !== req.user.uid ||
          driver.role !== "driver" ||
          driver.verificationStatus !== "approved" ||
          driver.isActive !== true
        ) {
          throw new RideError(403, "Geen toegang tot deze rit.");
        }

        // ==========================================
        // CHAUFFEUR ARRIVEERT
        // ==========================================

        if (action === "arrive") {
          if (ride.status !== "accepted") {
            throw new RideError(
              409,
              "Deze rit kan niet opnieuw op gearriveerd worden gezet."
            );
          }

          const pickup = ride.pickup;
          const location = ride.driverLocation;

          if (
            !isValidCoordinate(pickup) ||
            !location ||
            !Number.isFinite(location.lat) ||
            !Number.isFinite(location.lng) ||
            location.lat < -90 ||
            location.lat > 90 ||
            location.lng < -180 ||
            location.lng > 180
          ) {
            throw new RideError(
              409,
              "GPS-locatie is nog niet beschikbaar."
            );
          }
          const locationUpdatedAt = ride.driverLocationUpdatedAt;

          if (
            !locationUpdatedAt ||
            typeof locationUpdatedAt.toMillis !== "function"
          ) {
            throw new RideError(
              409,
              "Geen recente GPS-locatie beschikbaar."
            );
          }

          const locationAgeSeconds =
            (Date.now() - locationUpdatedAt.toMillis()) / 1000;

          if (
            !Number.isFinite(locationAgeSeconds) ||
            locationAgeSeconds < 0 ||
            locationAgeSeconds > MAX_LOCATION_AGE_SECONDS
          ) {
            throw new RideError(
              409,
              "Je GPS-locatie is verouderd. Probeer opnieuw."
            );
          }
          // Bereken afstand tot het ophaalpunt.
          const toRadians = (degrees) => degrees * Math.PI / 180;

          const dLat = toRadians(
            location.lat - pickup.latitude
          );

          const dLng = toRadians(
            location.lng - pickup.longitude
          );

          const a =
            Math.sin(dLat / 2) ** 2 +
            Math.cos(toRadians(pickup.latitude)) *
            Math.cos(toRadians(location.lat)) *
            Math.sin(dLng / 2) ** 2;

          const distanceMeters =
            6371000 * 2 *
            Math.asin(Math.sqrt(Math.min(1, a)));

          if (distanceMeters > 100) {
            throw new RideError(
              409,
              "Je bent nog te ver van het ophaalpunt."
            );
          }

          transaction.update(rideRef, {
            status: "arrived",
            arrivedAt: FieldValue.serverTimestamp(),

            isWaiting: true,
            currentWaitStartedAt: FieldValue.serverTimestamp(),
            totalWaitSeconds: 0,

            lastGpsPoint: FieldValue.delete(),
            updatedAt: FieldValue.serverTimestamp(),
          });

          return {
            success: true,
            status: "arrived",
            isWaiting: true,
          };
        }

        // ==========================================
        // CHAUFFEUR START DE RIT
        // ==========================================

        if (action === "start") {
          if (ride.status !== "arrived") {
            throw new RideError(
              409,
              "De chauffeur moet eerst arriveren."
            );
          }

          if (
            ride.isWaiting !== true ||
            !ride.currentWaitStartedAt ||
            typeof ride.currentWaitStartedAt.toMillis !== "function"
          ) {
            throw new RideError(
              409,
              "De aankomst-wachtklok ontbreekt."
            );
          }

          const waitSeconds = Math.max(
            0,
            Math.floor(
              (Date.now() -
                ride.currentWaitStartedAt.toMillis()) / 1000
            )
          );

          transaction.update(rideRef, {
            status: "started",
            startedAt: FieldValue.serverTimestamp(),

            isWaiting: false,
            currentWaitStartedAt: null,
            totalWaitSeconds: waitSeconds,

            liveDistanceKm: 0,
            lastGpsPoint: FieldValue.delete(),

            updatedAt: FieldValue.serverTimestamp(),
          });

          return {
            success: true,
            status: "started",
            totalWaitSeconds: waitSeconds,
          };
        }
      });

      return res.status(200).json(result);
    } catch (error) {
      if (error instanceof RideError) {
        return res.status(error.status).json({
          error: error.message,
        });
      }

      console.error("Ride status error:", error);

      return res.status(500).json({
        error: "Ritstatus wijzigen mislukt.",
      });
    }
  });
// ======================================================
// SECURE RIDE STATUS TRANSITIONS
// ======================================================


const NO_SHOW_SECONDS = 600;

router.post("/cancel", requireAuth, async (req, res) => {
  const { rideId, reason = "driver_cancelled" } = req.body ?? {};
  const driverId = req.user.uid;

  if (
    typeof rideId !== "string" ||
    !rideId.trim() ||
    rideId.includes("/")
  ) {
    return res.status(400).json({
      error: "Ongeldig rit-ID.",
    });
  }

  if (!["driver_cancelled", "passenger_no_show"].includes(reason)) {
    return res.status(400).json({
      error: "Ongeldige annuleringsreden.",
    });
  }

  try {
    const rideRef = db.collection("rides").doc(rideId);
    const driverRef = db.collection("users").doc(driverId);

    const result = await db.runTransaction(async (tx) => {
      const rideSnap = await tx.get(rideRef);
      const driverSnap = await tx.get(driverRef);

      if (!rideSnap.exists) {
        throw new RideError(404, "Rit niet gevonden.");
      }

      if (!driverSnap.exists) {
        throw new RideError(403, "Chauffeur niet gevonden.");
      }

      const ride = rideSnap.data();
      const driver = driverSnap.data();

      if (
        ride.driverId !== driverId ||
        driver.role !== "driver" ||
        driver.verificationStatus !== "approved" ||
        driver.isActive !== true
      ) {
        throw new RideError(403, "Je mag deze rit niet annuleren.");
      }

      if (!["accepted", "arrived"].includes(ride.status)) {
        throw new RideError(
          409,
          "Deze rit kan niet meer normaal worden geannuleerd."
        );
      }

      let totalWaitSeconds = ride.totalWaitSeconds ?? 0;

      if (!Number.isFinite(totalWaitSeconds) || totalWaitSeconds < 0) {
        throw new RideError(409, "Ongeldige wachttijd.");
      }

      let elapsedSeconds = 0;

      if (ride.status === "arrived") {
        if (
          ride.isWaiting !== true ||
          !ride.currentWaitStartedAt ||
          typeof ride.currentWaitStartedAt.toMillis !== "function"
        ) {
          throw new RideError(409, "De aankomst-wachtklok ontbreekt.");
        }

        elapsedSeconds = Math.max(
          0,
          Math.floor(
            (Date.now() - ride.currentWaitStartedAt.toMillis()) / 1000
          )
        );

        totalWaitSeconds += elapsedSeconds;
      }

      if (reason === "passenger_no_show") {
        if (ride.status !== "arrived") {
          throw new RideError(409, "Je moet eerst arriveren.");
        }

        if (elapsedSeconds < NO_SHOW_SECONDS) {
          throw new RideError(
            409,
            "No-show is pas na 10 minuten toegestaan."
          );
        }
      }
      const participants = await getRideParticipants(tx, ride);
      tx.update(rideRef, {
        status: "cancelled",
        cancelledBy: driverId,
        cancelledByRole: "driver",
        cancellationReason: reason,
        cancelledAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        isWaiting: false,
        currentWaitStartedAt: null,
        totalWaitSeconds,
        accruedWaitCost:
          Math.round(calculateWaitCost(totalWaitSeconds, getRidePricing(ride)) * 100) / 100,
        cancellationFee: 0,
        lastGpsPoint: FieldValue.delete(),
      });
      clearActiveRide(tx, participants, rideId);
      return {
        success: true,
        status: "cancelled",
        cancellationReason: reason,
        totalWaitSeconds,
      };
    });

    return res.status(200).json(result);
  } catch (error) {
    if (error instanceof RideError) {
      return res.status(error.status).json({
        error: error.message,
      });
    }

    console.error("Cancel ride error:", error);

    return res.status(500).json({
      error: "Rit annuleren mislukt.",
    });
  }
});


router.post("/create", requireAuth, async (req, res) => {
    try {
      const passengerId = req.user.uid;
      const { pickup, destination } = req.body;

      if (
        !isValidCoordinate(pickup) ||
        !isValidCoordinate(destination)
      ) {
        throw new RideError(400, "Ongeldige ritlocaties.");
      }

      const passengerRef = db.collection("users").doc(passengerId);
      const profile = await passengerRef.get();

      if (!profile.exists || profile.data().role !== "passenger") {
        throw new RideError(403, "Alleen passagiers kunnen een rit bestellen.");
      }

      const activeQuery = db
        .collection("rides")
        .where("passengerId", "==", passengerId)
        .where("status", "in", ACTIVE_RIDE_STATUSES)
        .limit(1);

      // Voorkom onnodige routeberekening bij een bestaande rit.
      const existingRide = await activeQuery.get();

      if (!existingRide.empty) {
        return res.status(200).json({
          success: true,
          existing: true,
          rideId: existingRide.docs[0].id,
          status: existingRide.docs[0].data().status,
        });
      }

      let distanceKm;

      try {
        distanceKm = await calculateRouteDistance(pickup, destination);
      } catch (error) {
        console.error("Route calculation error:", error.message);
        throw new RideError(503, "Routeberekening tijdelijk niet beschikbaar.");
      }

      const pricing = getCurrentPricing();
      const price =
        Math.round(calculateTripFare(distanceKm, pricing) * 100) / 100;

      if (req.body.quoteOnly === true) {
        return res.json({
          success: true,
          quoteOnly: true,
          distanceKm,
          price,
          pricing,
        });
      }

      if (
        req.body.expectedPricing === undefined ||
        req.body.expectedPrice === undefined
      ) {
        throw new RideError(
          409,
          "Vraag eerst een prijsopgave op en bevestig de ritprijs."
        );
      }

      if (
        req.body.expectedPricing !== pricing.tariff ||
        req.body.expectedPrice !== price
      ) {
        throw new RideError(
          409,
          "De geschatte ritprijs is gewijzigd. Vraag opnieuw een prijs op."
        );
      }

      const rideRef = db.collection("rides").doc();

      const result = await db.runTransaction(async (tx) => {
        const passengerSnap = await tx.get(passengerRef);

        if (
          !passengerSnap.exists ||
          passengerSnap.data().role !== "passenger"
        ) {
          throw new RideError(403, "Ongeldig passagiersprofiel.");
        }

        const activeRides = await tx.get(activeQuery);

        if (!activeRides.empty) {
          const activeRide = activeRides.docs[0];

          return {
            success: true,
            existing: true,
            rideId: activeRide.id,
            status: activeRide.data().status,
          };
        }

        tx.set(rideRef, {
          passengerId,
          driverId: null,
          status: "searching",

          pickup: new GeoPoint(
            pickup.latitude,
            pickup.longitude
          ),

          destination: new GeoPoint(
            destination.latitude,
            destination.longitude
          ),

          distanceKm,
          price,
          pricing,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.update(passengerRef, {
          activeRideId: rideRef.id,
        });

        return {
          success: true,
          existing: false,
          rideId: rideRef.id,
          status: "searching",
          distanceKm,
          price,
          pricing,
        };
      });



return res.status(result.existing ? 200 : 201).json(result);

    } catch (error) {
      if (error instanceof RideError) {
        return res.status(error.status).json({
          error: error.message,
        });
      }

      console.error("Create ride error:", error);

      return res.status(500).json({
        error: "Rit bestellen mislukt.",
      });
    }
  });


// Only availability and new ride acceptance are version-gated. Existing
// rides can always be finished, cancelled or have their location updated.
router.post("/driver-availability", requireAuth, async (req, res) => {
  const { isOnline, appBuild } = req.body ?? {};
  if (typeof isOnline !== "boolean") {
    return res.status(400).json({ error: "Ongeldige beschikbaarheid." });
  }
  try {
    const driverRef = db.collection("users").doc(req.user.uid);
    await db.runTransaction(async (tx) => {
      const driverSnap = await tx.get(driverRef);
      const driver = driverSnap.data();
      if (!driverSnap.exists || driver.role !== "driver" ||
          (isOnline && (driver.verificationStatus !== "approved" || driver.isActive !== true))) {
        throw new RideError(403, "Geen toegang tot deze actie.");
      }
      if (isOnline) {
        const policy = await tx.get(driverPolicyRef);
        if (needsUpdate(normalizePolicy(policy.data()), appBuild)) {
          throw new RideError(426, updateRequiredMessage);
        }
      }
      tx.update(driverRef, {
        isOnline,
        lastActive: FieldValue.serverTimestamp(),
      });
    });
    return res.json({ success: true, isOnline });
  } catch (error) {
    if (error instanceof RideError) {
      return res.status(error.status).json({ error: error.message });
    }
    console.error("Driver availability error:", error);
    return res.status(503).json({ error: "Versiecontrole tijdelijk niet beschikbaar. Probeer opnieuw." });
  }
});

  router.post("/accept", requireAuth, async (req, res) => {
    try {
      const driverId = req.user.uid;
      const { rideId } = req.body;

      if (!isValidRideId(rideId)) {
        throw new RideError(400, "Ongeldige rit-ID.");
      }

      const rideRef = db.collection("rides").doc(rideId);
      const driverRef = db.collection("users").doc(driverId);

      const result = await db.runTransaction(async (tx) => {
        const driverSnap = await tx.get(driverRef);
        const rideSnap = await tx.get(rideRef);

        if (!driverSnap.exists) {
          throw new RideError(403, "Chauffeursprofiel niet gevonden.");
        }

        const driver = driverSnap.data();

        if (
          driver.role !== "driver" ||
          driver.verificationStatus !== "approved" ||
          driver.isActive !== true ||
          driver.isOnline !== true
        ) {
          throw new RideError(
            403,
            "Je bent niet beschikbaar om ritten te accepteren."
          );
        }

        if (!rideSnap.exists) {
          throw new RideError(404, "Rit niet gevonden.");
        }

        const ride = rideSnap.data();

        if (
          ride.status === "accepted" &&
          ride.driverId === driverId
        ) {
          return {
            success: true,
            rideId,
            status: "accepted",
          };
        }

        if (ride.status !== "searching" || ride.driverId != null) {
          throw new RideError(409, "Deze rit is niet meer beschikbaar.");
        }

        const policy = await tx.get(driverPolicyRef);
        if (needsUpdate(normalizePolicy(policy.data()), req.body?.appBuild)) {
          throw new RideError(426, updateRequiredMessage);
        }

        const activeQuery = db
          .collection("rides")
          .where("driverId", "==", driverId)
          .where("status", "in", ACTIVE_RIDE_STATUSES)
          .limit(1);

        const activeRides = await tx.get(activeQuery);

        if (!activeRides.empty) {
          throw new RideError(409, "Je hebt al een actieve rit.");
        }

        const ratingCount = Number.isFinite(driver.ratingCount)
  ? driver.ratingCount
  : 0;

const ratingSum = Number.isFinite(driver.ratingSum)
  ? driver.ratingSum
  : 0;

const driverInfo = {
  name: driver.name ?? "Chauffeur",
  vehicle: driver.vehicle ?? "",
  plateNumber: driver.plateNumber ?? "",
  phone: driver.phone ?? "",
  ratingCount,
  averageRating: ratingCount > 0
    ? Math.round((ratingSum / ratingCount) * 10) / 10
    : null,
};

tx.update(rideRef, {
  driverId,
  driverInfo,
  status: "accepted",
  acceptedAt: FieldValue.serverTimestamp(),
  updatedAt: FieldValue.serverTimestamp(),
});

        tx.update(driverRef, {
          activeRideId: rideId,
        });

        return {
          success: true,
          rideId,
          status: "accepted",
        };
      });

      return res.status(200).json(result);

    } catch (error) {
      if (error instanceof RideError) {
        return res.status(error.status).json({
          error: error.message,
        });
      }

      console.error("Accept ride error:", error);

      return res.status(500).json({
        error: "Rit accepteren mislukt.",
      });
    }
  });

router.post("/passenger-cancel", requireAuth, async (req, res) => {
    try {
      const passengerId = req.user.uid;
      const { rideId } = req.body ?? {};

      if (!isValidRideId(rideId)) {
        throw new RideError(400, "Ongeldige rit-ID.");
      }

      const rideRef = db.collection("rides").doc(rideId);

      const result = await db.runTransaction(async (tx) => {
        const rideSnap = await tx.get(rideRef);

        if (!rideSnap.exists) {
          throw new RideError(404, "Rit niet gevonden.");
        }

        const ride = rideSnap.data();

        if (ride.passengerId !== passengerId) {
          throw new RideError(
            403,
            "Je mag deze rit niet annuleren."
          );
        }

        if (
          ride.status === "cancelled" &&
          ride.cancelledBy === passengerId
        ) {
          return {
            success: true,
            status: "cancelled",
          };
        }

        // if (
        //   !["searching", "accepted", "arrived"].includes(
        //     ride.status
        //   )
        // ) {
        //   throw new RideError(
        //     409,
        //     "Deze rit kan niet meer worden geannuleerd."
        //   );
        // }

        if (ride.status !== "searching") {
          throw new RideError(
            409,
            "Je kunt de rit niet meer annuleren nadat een chauffeur deze heeft geaccepteerd."
          );
        }

        const participants = await getRideParticipants(tx, ride);

        let totalWaitSeconds = ride.totalWaitSeconds ?? 0;

        if (
          !Number.isFinite(totalWaitSeconds) ||
          totalWaitSeconds < 0
        ) {
          throw new RideError(409, "Ongeldige wachttijd.");
        }

        if (ride.isWaiting === true) {
          const startedAt = ride.currentWaitStartedAt;

          if (
            !startedAt ||
            typeof startedAt.toMillis !== "function"
          ) {
            throw new RideError(
              409,
              "Starttijd van de wachtperiode ontbreekt."
            );
          }

          const elapsedSeconds = Math.max(
            0,
            Math.floor(
              (Date.now() - startedAt.toMillis()) / 1000
            )
          );

          totalWaitSeconds += elapsedSeconds;
        }

        const accruedWaitCost =
          Math.round(
            calculateWaitCost(totalWaitSeconds, getRidePricing(ride)) * 100
          ) / 100;

        tx.update(rideRef, {
          status: "cancelled",
          cancelledBy: passengerId,
          cancelledByRole: "passenger",
          cancellationReason: "passenger_cancelled",
          cancelledAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),

          isWaiting: false,
          currentWaitStartedAt: null,
          totalWaitSeconds,
          accruedWaitCost,
          cancellationFee: 0,

          lastGpsPoint: FieldValue.delete(),
        });

        clearActiveRide(tx, participants, rideId);

        return {
          success: true,
          status: "cancelled",
          cancellationFee: 0,
          totalWaitSeconds,
        };
      });

      return res.status(200).json(result);

    } catch (error) {
      if (error instanceof RideError) {
        return res.status(error.status).json({
          error: error.message,
        });
      }

      console.error("Passenger cancellation error:", error);

      return res.status(500).json({
        error: "Rit annuleren mislukt.",
      });
    }
  });

module.exports = router;
