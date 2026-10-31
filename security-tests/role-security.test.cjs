
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");

//test 1
test("Passenger cannot change role to admin", async () => {
  const testEnv = await initializeTestEnvironment({
    projectId: "demo-taxi-security",
    firestore: {
      host: "127.0.0.1",
      port: 8085,
      rules: readFileSync(
        path.join(__dirname, "..", "firestore.rules"),
        "utf8"
      ),
    },
  });

  try {
    const passengerId = "test-passenger-001";

    // Maak testgegevens aan zonder Security Rules
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context.firestore()
        .collection("users")
        .doc(passengerId)
        .set({
          name: "Test Passenger",
          role: "passenger",
          phone: "0000000",
        });
    });

    // Simuleer een ingelogde passagier
    const passenger = testEnv.authenticatedContext(passengerId);
    const passengerDoc = passenger.firestore()
      .collection("users")
      .doc(passengerId);

    // Deze wijziging moet door de regels worden geweigerd
    await assertFails(
      passengerDoc.update({
        role: "admin",
      })
    );
  } finally {
    await testEnv.cleanup();
  }
});

//t2
test("Firestore admin role without claim cannot edit other users", async () => {
    const testEnv = await initializeTestEnvironment({
      projectId: "demo-taxi-security",
      firestore: {
        host: "127.0.0.1",
        port: 8085,
        rules: readFileSync(
          path.join(__dirname, "..", "firestore.rules"),
          "utf8"
        ),
      },
    });

    try {
      const fakeAdminId = "fake-admin-001";
      const passengerId = "another-passenger-001";

      await testEnv.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();

        await db.collection("users").doc(fakeAdminId).set({
          name: "Fake Admin",
          role: "admin",
        });

        await db.collection("users").doc(passengerId).set({
          name: "Passenger",
          role: "passenger",
        });
      });

      // Heeft geen Firebase Admin Custom Claim
      const fakeAdmin = testEnv.authenticatedContext(fakeAdminId);

      await assertFails(
        fakeAdmin.firestore()
          .collection("users")
          .doc(passengerId)
          .update({
            name: "Changed by fake admin",
          })
      );
    } finally {
      await testEnv.cleanup();
    }
  });

//t3
test("Admin with custom claim can approve driver", async () => {
    const testEnv = await initializeTestEnvironment({
      projectId: "demo-taxi-security",
      firestore: {
        host: "127.0.0.1",
        port: 8085,
        rules: readFileSync(
          path.join(__dirname, "..", "firestore.rules"),
          "utf8"
        ),
      },
    });

    try {
      const driverId = "test-driver-001";

      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore()
          .collection("users")
          .doc(driverId)
          .set({
            name: "Test Driver",
            role: "driver",
            verificationStatus: "pending",
            isOnline: false,
            earnings: 0,
          });
      });

      // Simuleer een geverifieerde adminclaim
      const admin = testEnv.authenticatedContext(
        "test-admin-001",
        { admin: true }
      );

      const driverDoc = admin.firestore()
        .collection("users")
        .doc(driverId);

      await assertSucceeds(
        driverDoc.update({
          verificationStatus: "approved",
        })
      );
    } finally {
      await testEnv.cleanup();
    }
  });

//t4
test("Passenger cannot change price of existing ride", async () => {
    const testEnv = await initializeTestEnvironment({
      projectId: "demo-taxi-security",
      firestore: {
        host: "127.0.0.1",
        port: 8085,
        rules: readFileSync(
          path.join(__dirname, "..", "firestore.rules"),
          "utf8"
        ),
      },
    });

    try {
      const passengerId = "test-passenger-price";
      const rideId = "test-ride-price";

      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore()
          .collection("rides")
          .doc(rideId)
          .set({
            passengerId,
            driverId: null,
            status: "searching",
            distanceKm: 5,
            price: 103,
          });
      });

      const passenger = testEnv.authenticatedContext(passengerId);

      const rideDoc = passenger.firestore()
        .collection("rides")
        .doc(rideId);

      await assertFails(
        rideDoc.update({ price: 1 })
      );
    } finally {
      await testEnv.cleanup();
    }
  });
//t5
  test("Passenger can cancel own searching ride", async () => {
    const testEnv = await initializeTestEnvironment({
      projectId: "demo-taxi-security",
      firestore: {
        host: "127.0.0.1",
        port: 8085,
        rules: readFileSync(
          path.join(__dirname, "..", "firestore.rules"),
          "utf8"
        ),
      },
    });

    try {
      const passengerId = "test-passenger-cancel";
      const rideId = "test-ride-cancel";

      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore()
          .collection("rides")
          .doc(rideId)
          .set({
            passengerId,
            driverId: null,
            status: "searching",
            distanceKm: 5,
            price: 103,
          });
      });

      const passenger = testEnv.authenticatedContext(passengerId);

      const rideDoc = passenger.firestore()
        .collection("rides")
        .doc(rideId);

      await assertSucceeds(
        rideDoc.update({ status: "cancelled" })
      );
    } finally {
      await testEnv.cleanup();
    }
  });

//t6
  test("Driver cannot manipulate ride price", async () => {
    const testEnv = await initializeTestEnvironment({
      projectId: "demo-taxi-security",
      firestore: {
        host: "127.0.0.1",
        port: 8085,
        rules: readFileSync(
          path.join(__dirname, "..", "firestore.rules"),
          "utf8"
        ),
      },
    });

    try {
      const driverId = "test-driver-price";
      const rideId = "test-ride-driver-price";

      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore()
          .collection("rides")
          .doc(rideId)
          .set({
            passengerId: "test-passenger",
            driverId,
            status: "started",
            distanceKm: 5,
            price: 103,
            liveFare: 103,
          });
      });

      const driver = testEnv.authenticatedContext(driverId);

      const rideDoc = driver.firestore()
        .collection("rides")
        .doc(rideId);

      await assertFails(
        rideDoc.update({
          price: 999999,
        })
      );
    } finally {
      await testEnv.cleanup();
    }
  });

  //t7
  test("Driver cannot change price while accepting ride", async () => {
    const testEnv = await initializeTestEnvironment({
      projectId: "demo-taxi-security",
      firestore: {
        host: "127.0.0.1",
        port: 8085,
        rules: readFileSync(
          path.join(__dirname, "..", "firestore.rules"),
          "utf8"
        ),
      },
    });

    try {
      const driverId = "test-driver-accept";
      const rideId = "test-ride-accept";

      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore()
          .collection("rides")
          .doc(rideId)
          .set({
            passengerId: "test-passenger-accept",
            driverId: null,
            status: "searching",
            distanceKm: 5,
            price: 103,
          });
      });

      const driver = testEnv.authenticatedContext(driverId);

      const rideDoc = driver.firestore()
        .collection("rides")
        .doc(rideId);

      await assertFails(
        rideDoc.update({
          driverId: driverId,
          status: "accepted",
          price: 1,
        })
      );
    } finally {
      await testEnv.cleanup();
    }
  });


  //t8
test("Driver can accept available ride without changing price", async () => {
    const testEnv = await initializeTestEnvironment({
      projectId: "demo-taxi-security",
      firestore: {
        host: "127.0.0.1",
        port: 8085,
        rules: readFileSync(
          path.join(__dirname, "..", "firestore.rules"),
          "utf8"
        ),
      },
    });

    try {
      const driverId = "test-driver-valid-accept";
      const rideId = "test-ride-valid-accept";

      await testEnv.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();

        await db.collection("users").doc(driverId).set({
          name: "Approved Driver",
          role: "driver",
          verificationStatus: "approved",
          isOnline: true,
          earnings: 0,
        });

        await db.collection("rides").doc(rideId).set({
          passengerId: "test-passenger-valid",
          driverId: null,
          status: "searching",
          distanceKm: 5,
          price: 103,
        });
      });


      const driver = testEnv.authenticatedContext(driverId);

      const rideDoc = driver.firestore()
        .collection("rides")
        .doc(rideId);

      await assertSucceeds(
        rideDoc.update({
          driverId: driverId,
          status: "accepted",
        })
      );
    } finally {
      await testEnv.cleanup();
    }
  });




  test("Pending driver cannot accept a ride", async () => {
    const testEnv = await initializeTestEnvironment({
      projectId: "demo-taxi-security",
      firestore: {
        host: "127.0.0.1",
        port: 8085,
        rules: readFileSync(
          path.join(__dirname, "..", "firestore.rules"),
          "utf8"
        ),
      },
    });

    try {
      const driverId = "test-pending-driver";
      const rideId = "test-ride-pending-driver";

      await testEnv.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();

        await db.collection("users").doc(driverId).set({
          name: "Pending Driver",
          role: "driver",
          verificationStatus: "pending",
          isOnline: false,
          earnings: 0,
        });

        await db.collection("rides").doc(rideId).set({
          passengerId: "test-passenger-pending",
          driverId: null,
          status: "searching",
          distanceKm: 5,
          price: 103,
        });
      });

      const driver = testEnv.authenticatedContext(driverId);

      await assertFails(
        driver.firestore()
          .collection("rides")
          .doc(rideId)
          .update({
            driverId,
            status: "accepted",
          })
      );
    } finally {
      await testEnv.cleanup();
    }
  });


  //t10

test("Driver cannot approve themselves", async () => {
    const testEnv = await initializeTestEnvironment({
      projectId: "demo-taxi-security",
      firestore: {
        host: "127.0.0.1",
        port: 8085,
        rules: readFileSync(
          path.join(__dirname, "..", "firestore.rules"),
          "utf8"
        ),
      },
    });

    try {
      const driverId = "test-self-approval-driver";

      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore()
          .collection("users")
          .doc(driverId)
          .set({
            name: "Test Driver",
            role: "driver",
            verificationStatus: "pending",
            isOnline: false,
            earnings: 0,
          });
      });

      const driver = testEnv.authenticatedContext(driverId);

      await assertFails(
        driver.firestore()
          .collection("users")
          .doc(driverId)
          .update({
            verificationStatus: "approved",
          })
      );
    } finally {
      await testEnv.cleanup();
    }
  });

  //t11

  test("Driver cannot register as already approved", async () => {
    const testEnv = await initializeTestEnvironment({
      projectId: "demo-taxi-security",
      firestore: {
        host: "127.0.0.1",
        port: 8085,
        rules: readFileSync(
          path.join(__dirname, "..", "firestore.rules"),
          "utf8"
        ),
      },
    });

    try {
      const driverId = "test-driver-fake-approval";

      // Verwijder eventueel bestaande testgegevens.
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore()
          .collection("users")
          .doc(driverId)
          .delete();
      });

      // Controleer of het document echt niet meer bestaat.
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const snapshot = await context.firestore()
          .collection("users")
          .doc(driverId)
          .get();

        console.log("Document exists before test:", snapshot.exists);
      });

      const driver = testEnv.authenticatedContext(driverId);

      // Een chauffeur mag zichzelf niet direct goedkeuren.
      await assertFails(
        driver.firestore()
          .collection("users")
          .doc(driverId)
          .set({
            name: "Fake Approved Driver",
            role: "driver",
            verificationStatus: "approved",
            isOnline: true,
            earnings: 999999,
          })
      );
    } finally {
      await testEnv.cleanup();
    }
  });

//t12


test("Driver cannot manipulate own earnings", async () => {
    const testEnv = await initializeTestEnvironment({
      projectId: "demo-taxi-security",
      firestore: {
        host: "127.0.0.1",
        port: 8085,
        rules: readFileSync(
          path.join(__dirname, "..", "firestore.rules"),
          "utf8"
        ),
      },
    });

    try {
      const driverId = "test-driver-earnings";

      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore()
          .collection("users")
          .doc(driverId)
          .set({
            name: "Test Driver",
            role: "driver",
            verificationStatus: "approved",
            isOnline: true,
            earnings: 100,
          });
      });

      const driver = testEnv.authenticatedContext(driverId);

      await assertFails(
        driver.firestore()
          .collection("users")
          .doc(driverId)
          .update({
            earnings: 999999,
          })
      );
    } finally {
      await testEnv.cleanup();
    }
  });

// t13 - Driver cannot manipulate finalPrice

test("Driver cannot manipulate finalPrice", async () => {
  const testEnv = await initializeTestEnvironment({
    projectId: "demo-taxi-security",
    firestore: {
      host: "127.0.0.1",
      port: 8085,
      rules: readFileSync(
        path.join(__dirname, "..", "firestore.rules"),
        "utf8"
      ),
    },
  });

  try {
    const driverId = "test-driver-final-price";
    const rideId = "test-ride-final-price";

    // Testgegevens aanmaken zonder security rules.
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context.firestore()
        .collection("rides")
        .doc(rideId)
        .set({
          passengerId: "test-passenger-final-price",
          driverId: driverId,
          status: "started",
          price: 50,
          finalPrice: 50,
        });
    });

    // Simuleer een ingelogde chauffeur.
    const driver = testEnv.authenticatedContext(driverId);

    // De chauffeur probeert de definitieve prijs te verhogen.
    await assertFails(
      driver.firestore()
        .collection("rides")
        .doc(rideId)
        .update({
          finalPrice: 999999,
        })
    );
  } finally {
    await testEnv.cleanup();
  }
});
