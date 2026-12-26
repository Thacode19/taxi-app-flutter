
const { readFileSync } = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const { GeoPoint } = require("firebase/firestore");
const { serverTimestamp } = require("firebase/firestore");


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
  test("Passenger cannot cancel own searching ride directly in Firestore", async () => {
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

      await assertFails(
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
test("Driver cannot accept available ride directly in Firestore even without changing price", async () => {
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

      await assertFails(
        rideDoc.update({
          driverId: driverId,
          status: "accepted",
          acceptedAt: require("firebase/firestore").serverTimestamp(),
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



 // t14 - Driver cannot complete ride directly

test("Driver cannot complete ride directly", async () => {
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
    const driverId = "test-driver-direct-completion";
    const rideId = "test-ride-direct-completion";

    // Maak een gestarte testrit aan zonder security rules.
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context.firestore()
        .collection("rides")
        .doc(rideId)
        .set({
          passengerId: "test-passenger-direct-completion",
          driverId: driverId,
          status: "started",
          liveDistanceKm: 5,
          totalWaitSeconds: 360,
        });
    });

    // Simuleer een ingelogde chauffeur.
    const driver = testEnv.authenticatedContext(driverId);

    // De chauffeur probeert de rit rechtstreeks af te ronden.
    await assertFails(
      driver.firestore()
        .collection("rides")
        .doc(rideId)
        .update({
          status: "completed",
        })
    );
  } finally {
    await testEnv.cleanup();
  }
});


 // t15 - Driver cannot manipulate ride distance

test("Driver cannot manipulate ride distance", async () => {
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
    const driverId = "test-driver-distance";
    const rideId = "test-ride-distance";

    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context.firestore()
        .collection("rides")
        .doc(rideId)
        .set({
          passengerId: "test-passenger-distance",
          driverId: driverId,
          status: "started",
          liveDistanceKm: 5,
          totalWaitSeconds: 360,
        });
    });

    const driver = testEnv.authenticatedContext(driverId);

    // Probeer de afstand frauduleus te verhogen.
    await assertFails(
      driver.firestore()
        .collection("rides")
        .doc(rideId)
        .update({
          liveDistanceKm: 500,
        })
    );
  } finally {
    await testEnv.cleanup();
  }
});


test("Driver cannot manipulate waiting fields directly", async () => {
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
      const driverId = "test-driver-wait-security";
      const rideId = "test-ride-wait-security";
  
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();
  
        await db.collection("users").doc(driverId).set({
          role: "driver",
          verificationStatus: "approved",
          isOnline: true,
          earnings: 0,
        });
  
        await db.collection("rides").doc(rideId).set({
          passengerId: "test-passenger-wait-security",
          driverId,
          status: "started",
          isWaiting: false,
          currentWaitStartedAt: null,
          totalWaitSeconds: 100,
        });
      });
  
      const driver = testEnv.authenticatedContext(driverId);
  
      const rideDoc = driver.firestore()
        .collection("rides")
        .doc(rideId);
  
      await assertFails(
        rideDoc.update({ isWaiting: true })
      );
  
      await assertFails(
        rideDoc.update({
          currentWaitStartedAt: new Date(),
        })
      );
  
      await assertFails(
        rideDoc.update({
          totalWaitSeconds: 999999,
        })
      );
  
      await assertFails(
        rideDoc.update({
          passengerId: "another-passenger",
        })
      );
  
      await assertFails(
        rideDoc.update({
          driverId: "another-driver",
        })
      );
  
    } finally {
      await testEnv.cleanup();
    }
  });
  
  
test("Driver cannot update GPS coordinates directly", async () => {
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
      const driverId = "test-driver-location";
      const rideId = "test-ride-location";
  
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();
  
        await db.collection("users").doc(driverId).set({
          role: "driver",
          verificationStatus: "approved",
          isOnline: true,
          earnings: 0,
        });
  
        await db.collection("rides").doc(rideId).set({
          passengerId: "test-passenger-location",
          driverId,
          status: "started",
          driverLat: 5.82,
          driverLng: -55.20,
        });
      });
  
      const driver = testEnv.authenticatedContext(driverId);
  
      await assertFails(
        driver.firestore()
          .collection("rides")
          .doc(rideId)
          .update({
            driverLat: 5.83,
            driverLng: -55.21,
          })
      );
    } finally {
      await testEnv.cleanup();
    }
  });
  
  
test("Approved driver cannot start an arrived ride directly in Firestore", async () => {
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
      const driverId = "test-driver-start-ride";
      const rideId = "test-ride-start";
  
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();
  
        await db.collection("users").doc(driverId).set({
          role: "driver",
          verificationStatus: "approved",
          isOnline: true,
          earnings: 0,
        });
  
        await db.collection("rides").doc(rideId).set({
          passengerId: "test-passenger-start",
          driverId,
          status: "arrived",
        });
      });
  
      const driver = testEnv.authenticatedContext(driverId);
  
      await assertFails(
        driver.firestore()
          .collection("rides")
          .doc(rideId)
          .update({
            status: "started",
          })
      );
    } finally {
      await testEnv.cleanup();
    }
  });

  
test("Approved driver cannot arrive or start directly even with server timestamps", async () => {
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
      const driverId = "test-driver-timestamps";
      const rideId = "test-ride-timestamps";
  
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();
  
        await db.collection("users").doc(driverId).set({
          role: "driver",
          verificationStatus: "approved",
          isOnline: true,
          earnings: 0,
        });
  
        await db.collection("rides").doc(rideId).set({
          passengerId: "test-passenger-timestamps",
          driverId,
          status: "accepted",
        });
      });
  
      const driver = testEnv.authenticatedContext(driverId);
      const db = driver.firestore();
      const rideDoc = db.collection("rides").doc(rideId);
  
      const firebase = require("firebase/compat/app");
require("firebase/compat/firestore");
const FieldValue = firebase.firestore.FieldValue;
  
      // Chauffeur arriveert.
      await assertFails(
        rideDoc.update({
          status: "arrived",
          updatedAt: FieldValue.serverTimestamp(),
          arrivedAt: FieldValue.serverTimestamp(),
        })
      );
  
      // Seed a legitimate arrived state as the backend would do. Even then
      // the client must not bypass the API to start the trip.
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await context.firestore().collection("rides").doc(rideId).update({
          status: "arrived",
        });
      });

      // Chauffeur probeert de rit rechtstreeks te starten.
      await assertFails(
        rideDoc.update({
          status: "started",
          updatedAt: FieldValue.serverTimestamp(),
          startedAt: FieldValue.serverTimestamp(),
        })
      );
  
    } finally {
      await testEnv.cleanup();
    }
  });
  
  
test("Driver cannot fake acceptedAt timestamp", async () => {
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
      const driverId = "test-driver-fake-time";
      const rideId = "test-ride-fake-time";
  
      await testEnv.withSecurityRulesDisabled(async (context) => {
        const db = context.firestore();
  
        await db.collection("users").doc(driverId).set({
          role: "driver",
          verificationStatus: "approved",
          isOnline: true,
          earnings: 0,
        });
  
        await db.collection("rides").doc(rideId).set({
          passengerId: "test-passenger-fake-time",
          driverId: null,
          status: "searching",
          price: 100,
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
            acceptedAt: new Date("2020-01-01T00:00:00Z"),
          })
      );
    } finally {
      await testEnv.cleanup();
    }
  });

test("Approved driver cannot update driverLocation directly", async () => {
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
    const driverId = "test-driver-location-map";
    const rideId = "test-ride-location-map";

    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();

      await db.collection("users").doc(driverId).set({
        role: "driver",
        verificationStatus: "approved",
        isOnline: true,
      });

      await db.collection("rides").doc(rideId).set({
        passengerId: "test-passenger-location-map",
        driverId,
        status: "started",
        driverLocation: {
          lat: 5.82,
          lng: -55.20,
        },
      });
    });

    const driver = testEnv.authenticatedContext(driverId);

    await assertFails(
      driver.firestore()
        .collection("rides")
        .doc(rideId)
        .update({
          driverLocation: {
            lat: 5.83,
            lng: -55.21,
          },
        })
    );
  } finally {
    await testEnv.cleanup();
  }
});

test("Other driver cannot update assigned ride location", async () => {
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
    const assignedDriverId = "test-driver-location-owner";
    const otherDriverId = "test-driver-location-other";
    const rideId = "test-ride-location-protected";

    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();

      for (const driverId of [assignedDriverId, otherDriverId]) {
        await db.collection("users").doc(driverId).set({
          role: "driver",
          verificationStatus: "approved",
          isOnline: true,
        });
      }

      await db.collection("rides").doc(rideId).set({
        passengerId: "test-passenger-location-protected",
        driverId: assignedDriverId,
        status: "started",
        driverLocation: {
          lat: 5.82,
          lng: -55.20,
        },
      });
    });

    const otherDriver = testEnv.authenticatedContext(otherDriverId);

    await assertFails(
      otherDriver.firestore()
        .collection("rides")
        .doc(rideId)
        .update({
          driverLocation: {
            lat: 5.90,
            lng: -55.30,
          },
        })
    );
  } finally {
    await testEnv.cleanup();
  }
});

test("Driver cannot update invalid GPS coordinates", async () => {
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
    const driverId = "test-driver-invalid-gps";
    const rideId = "test-ride-invalid-gps";

    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();

      await db.collection("users").doc(driverId).set({
        role: "driver",
        verificationStatus: "approved",
      });

      await db.collection("rides").doc(rideId).set({
        passengerId: "test-passenger-invalid-gps",
        driverId,
        status: "started",
        driverLocation: {
          lat: 5.82,
          lng: -55.20,
        },
      });
    });

    const driver = testEnv.authenticatedContext(driverId);
    const rideRef = driver.firestore().collection("rides").doc(rideId);

    await assertFails(
      rideRef.update({
        driverLocation: {
          lat: 150,
          lng: -55.20,
        },
      })
    );

    await assertFails(
      rideRef.update({
        driverLocation: {
          lat: 5.82,
          lng: 200,
        },
      })
    );

    await assertFails(
      rideRef.update({
        driverLocation: {
          lat: "fake",
          lng: -55.20,
        },
      })
    );
  } finally {
    await testEnv.cleanup();
  }
});

test("Passenger cannot create ride with forged protected fields", async () => {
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
    const passengerId = "test-passenger-forged-create";
    const passenger = testEnv.authenticatedContext(passengerId);

    await assertFails(
      passenger.firestore().collection("rides").add({
        passengerId,
        driverId: "fake-driver",
        status: "started",
        pickup: new GeoPoint(5.82, -55.20),
        destination: new GeoPoint(5.85, -55.18),
        distanceKm: 3,
        price: 25,
        liveDistanceKm: 9999,
        finalPrice: 999999,
        createdAt: new Date(),
      })
    );
  } finally {
    await testEnv.cleanup();
  }
});
  

test("Passenger cannot create even a valid searching ride directly in Firestore", async () => {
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
    const passengerId = "test-passenger-valid-create";
    const passenger = testEnv.authenticatedContext(passengerId);

    await assertFails(
      passenger.firestore().collection("rides").add({
        passengerId,
        driverId: null,
        status: "searching",
        pickup: new GeoPoint(5.82, -55.20),
        destination: new GeoPoint(5.85, -55.18),
        distanceKm: 4.5,
        price: 35,
        createdAt: serverTimestamp(),
      })
    );
  } finally {
    await testEnv.cleanup();
  }
});

test("Driver cannot start ride while waiting", async () => {
  const testEnv = await initializeTestEnvironment({
    projectId: "demo-taxi-security",
    firestore: {
      host: "127.0.0.1",
      port: 8085,
      rules: readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8"),
    },
  });

  try {
    const driverId = "test-driver-active-wait";
    const rideId = "test-ride-active-wait";

    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();

      await db.collection("users").doc(driverId).set({
        role: "driver",
        verificationStatus: "approved",
        isOnline: true,
      });

      await db.collection("rides").doc(rideId).set({
        passengerId: "test-passenger-active-wait",
        driverId,
        status: "arrived",
        isWaiting: true,
      });
    });

    const driver = testEnv.authenticatedContext(driverId);

    await assertFails(
      driver.firestore()
        .collection("rides")
        .doc(rideId)
        .update({
          status: "started",
          updatedAt: serverTimestamp(),
          startedAt: serverTimestamp(),
        })
    );
  } finally {
    await testEnv.cleanup();
  }
});

test("Driver cannot skip arrived status", async () => {
  const testEnv = await initializeTestEnvironment({
    projectId: "demo-taxi-security",
    firestore: {
      host: "127.0.0.1",
      port: 8085,
      rules: readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8"),
    },
  });

  try {
    const driverId = "driver-skip-arrived";
    const rideId = "ride-skip-arrived";

    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();

      await db.collection("users").doc(driverId).set({
        role: "driver",
        verificationStatus: "approved",
        isOnline: true,
      });

      await db.collection("rides").doc(rideId).set({
        passengerId: "passenger-001",
        driverId,
        status: "accepted",
        isWaiting: false,
      });
    });

    const driver = testEnv.authenticatedContext(driverId);

    await assertFails(
      driver.firestore().collection("rides").doc(rideId).update({
        status: "started",
        updatedAt: serverTimestamp(),
        startedAt: serverTimestamp(),
      })
    );
  } finally {
    await testEnv.cleanup();
  }
});
test("Driver update policy blocks legacy online writes, permits offline, denies policy edits", async () => {
  const testEnv = await initializeTestEnvironment({
    projectId: "demo-taxi-security",
    firestore: {
      host: "127.0.0.1", port: 8085,
      rules: readFileSync(path.join(__dirname, "..", "firestore.rules"), "utf8"),
    },
  });
  const uid = "driver-update-policy-test";
  try {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await db.collection("appConfig").doc("driverAndroid").delete();
      await db.collection("users").doc(uid).set({
        role: "driver", verificationStatus: "approved", isActive: true, isOnline: false,
      });
    });
    const db = testEnv.authenticatedContext(uid).firestore();
    const doc = db.collection("users").doc(uid);
    const policy = db.collection("appConfig").doc("driverAndroid");
    await assertSucceeds(doc.update({ isOnline: true }));
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await context.firestore().collection("appConfig").doc("driverAndroid").set({
        minimumBuild: 3, latestBuild: 3,
        downloadUrl: "https://github.com/Thacode19/taxi-app-flutter/releases/download/v1.0.1/zizzr-driver.apk",
      });
    });
    await assertSucceeds(policy.get());
    await assertFails(policy.update({ minimumBuild: 0 }));
    await assertSucceeds(doc.update({ isOnline: false }));
    await assertFails(doc.update({ isOnline: true }));
  } finally {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await db.collection("appConfig").doc("driverAndroid").delete();
      await db.collection("users").doc(uid).delete();
    });
    await testEnv.cleanup();
  }
});
