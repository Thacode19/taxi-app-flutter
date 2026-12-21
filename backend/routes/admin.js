"use strict";

const express = require("express");
const { FieldValue } = require("firebase-admin/firestore");
const { db } = require("../firebase");
const { requireAdmin } = require("../middleware/admin");
const {
  calculateWaitCost,
  getRidePricing,
} = require("../fare_calculator");

const router = express.Router();

const ACTIVE_STATUSES = [
  "searching",
  "accepted",
  "arrived",
  "started",
];

const CANCELLABLE_STATUSES = [
  "searching",
  "accepted",
  "arrived",
];

class AdminError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function validId(id) {
  return (
    typeof id === "string" &&
    id.length > 0 &&
    id.length <= 1500 &&
    id.trim() === id &&
    !id.includes("/") &&
    id !== "." &&
    id !== ".."
  );
}

function handleError(res, error) {
  if (error instanceof AdminError) {
    return res.status(error.status).json({
      error: error.message,
    });
  }

  console.error("Admin operation failed:", error.code);

  return res.status(500).json({
    error: "Administratieve handeling mislukt.",
  });
}

router.use(requireAdmin);

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/rides/active", async (req, res) => {
  try {
    const snapshot = await db
      .collection("rides")
      .where("status", "in", ACTIVE_STATUSES)
      .limit(101)
      .get();

    const rides = snapshot.docs.slice(0, 100).map((doc) => {
      const ride = doc.data();

      return {
        id: doc.id,
        status: ride.status,
        passengerId: ride.passengerId ?? null,
        driverId: ride.driverId ?? null,
        driverName: ride.driverInfo?.name ?? null,
        price: ride.price ?? null,
        distanceKm: ride.distanceKm ?? null,
        liveDistanceKm: ride.liveDistanceKm ?? null,
        totalWaitSeconds: ride.totalWaitSeconds ?? 0,
        createdAt: ride.createdAt?.toMillis?.() ?? null,
        canCancel: CANCELLABLE_STATUSES.includes(ride.status),
      };
    });

    return res.json({
      success: true,
      rides,
      truncated: snapshot.size > 100,
    });
  } catch (error) {
    return handleError(res, error);
  }
});

router.post("/rides/cancel", async (req, res) => {
  try {
    const { rideId, reason, expectedStatus } = req.body ?? {};

    if (!validId(rideId)) {
      throw new AdminError(400, "Ongeldig rit-ID.");
    }

    if (
      typeof reason !== "string" ||
      reason.trim().length < 5 ||
      reason.trim().length > 500
    ) {
      throw new AdminError(
        400,
        "Geef een reden van 5 tot 500 tekens."
      );
    }

    if (!CANCELLABLE_STATUSES.includes(expectedStatus)) {
      throw new AdminError(400, "Ongeldige verwachte ritstatus.");
    }

    const adminId = req.user.uid;
    const cleanReason = reason.trim();

    const rideRef = db.collection("rides").doc(rideId);
    const auditRef = db.collection("adminAuditLogs").doc();

    const result = await db.runTransaction(async (tx) => {
      const rideSnap = await tx.get(rideRef);

      if (!rideSnap.exists) {
        throw new AdminError(404, "Rit niet gevonden.");
      }

      const ride = rideSnap.data();

      // Controleer herhaalde verzoeken via de beveiligde auditlog.
      if (
        ride.status === "cancelled" &&
        ride.cancelledByRole === "admin" &&
        ride.cancelledBy === adminId &&
        validId(ride.adminCancellationAuditId)
      ) {
        const previousAudit = await tx.get(
          db.collection("adminAuditLogs")
            .doc(ride.adminCancellationAuditId)
        );

        const log = previousAudit.data();

        if (
          previousAudit.exists &&
          log.action === "ride_cancelled" &&
          log.rideId === rideId &&
          log.adminId === adminId &&
          log.reason === cleanReason &&
          log.previousStatus === expectedStatus &&
          log.newStatus === "cancelled"
        ) {
          return {
            success: true,
            status: "cancelled",
            alreadyCancelled: true,
            auditId: previousAudit.id,
          };
        }
      }

      if (!CANCELLABLE_STATUSES.includes(ride.status)) {
        throw new AdminError(
          409,
          "Deze rit kan niet administratief worden geannuleerd."
        );
      }

      if (ride.status !== expectedStatus) {
        throw new AdminError(
          409,
          "De ritstatus is gewijzigd. Vernieuw het overzicht."
        );
      }

      let totalWaitSeconds = ride.totalWaitSeconds ?? 0;

      if (!Number.isFinite(totalWaitSeconds) || totalWaitSeconds < 0) {
        throw new AdminError(409, "Ongeldige wachttijd.");
      }

      if (ride.isWaiting === true) {
        const startedAt = ride.currentWaitStartedAt;

        if (!startedAt || typeof startedAt.toMillis !== "function") {
          throw new AdminError(409, "Wachtklok ontbreekt.");
        }

        totalWaitSeconds += Math.max(
          0,
          Math.floor((Date.now() - startedAt.toMillis()) / 1000)
        );
      }

      const accruedWaitCost =
        Math.round(
          calculateWaitCost(totalWaitSeconds, getRidePricing(ride)) * 100
        ) / 100;

      if (!Number.isFinite(accruedWaitCost) || accruedWaitCost < 0) {
        throw new AdminError(409, "Ongeldige wachtkosten.");
      }

      const participantIds = [...new Set(
        [ride.passengerId, ride.driverId].filter(validId)
      )];

      const participants = await Promise.all(
        participantIds.map((id) =>
          tx.get(db.collection("users").doc(id))
        )
      );

      const releasedUsers = [];

      tx.update(rideRef, {
        status: "cancelled",
        cancelledBy: adminId,
        cancelledByRole: "admin",
        cancellationReason: "admin_cancelled",
        adminCancellationReason: FieldValue.delete(),
        adminCancellationAuditId: auditRef.id,
        cancelledAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        isWaiting: false,
        currentWaitStartedAt: null,
        totalWaitSeconds,
        accruedWaitCost,
        cancellationFee: 0,
        lastGpsPoint: FieldValue.delete(),
      });

      for (const participant of participants) {
        if (
          participant.exists &&
          participant.data().activeRideId === rideId
        ) {
          tx.update(participant.ref, {
            activeRideId: null,
          });

          releasedUsers.push(participant.id);
        }
      }

      tx.create(auditRef, {
        action: "ride_cancelled",
        adminId,
        rideId,
        previousStatus: ride.status,
        newStatus: "cancelled",
        reason: cleanReason,
        releasedUsers,
        totalWaitSeconds,
        accruedWaitCost,
        createdAt: FieldValue.serverTimestamp(),
      });

      return {
        success: true,
        status: "cancelled",
        auditId: auditRef.id,
      };
    });

    return res.json(result);
  } catch (error) {
    return handleError(res, error);
  }
});

router.get("/audit", async (req, res) => {
  try {
    const snapshot = await db
      .collection("adminAuditLogs")
      .orderBy("createdAt", "desc")
      .limit(50)
      .get();

    return res.json({
      success: true,
      logs: snapshot.docs.map((doc) => {
        const data = doc.data();

        return {
          id: doc.id,
          ...data,
          createdAt: data.createdAt?.toMillis?.() ?? null,
        };
      }),
    });
  } catch (error) {
    return handleError(res, error);
  }
});

module.exports = router;