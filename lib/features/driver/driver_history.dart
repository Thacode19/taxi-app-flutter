import 'package:flutter/material.dart';
import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_firestore/cloud_firestore.dart';

class DriverHistoryScreen extends StatelessWidget {
  const DriverHistoryScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final driver = FirebaseAuth.instance.currentUser!;

    return Scaffold(
      appBar: AppBar(title: const Text("Verdiensten & ritten")),
      body: Column(
        children: [
          // Totale verdiensten, live vanuit het profiel
          StreamBuilder<DocumentSnapshot>(
            stream: FirebaseFirestore.instance
                .collection('users')
                .doc(driver.uid)
                .snapshots(),
            builder: (context, snap) {
              final earnings = snap.hasData && snap.data!.exists
                  ? ((snap.data!.data() as Map<String, dynamic>)['earnings'] ??
                        0)
                  : 0;
              final userData = snap.hasData && snap.data!.exists
                  ? snap.data!.data() as Map<String, dynamic>
                  : <String, dynamic>{};
              final ratingCount = userData['ratingCount'] ?? 0;
              final ratingSum = userData['ratingSum'] ?? 0;
              final avgRating = ratingCount > 0
                  ? (ratingSum / ratingCount)
                  : null;

              return Container(
                width: double.infinity,
                margin: const EdgeInsets.all(12),
                padding: const EdgeInsets.all(20),
                decoration: BoxDecoration(
                  color: const Color(0xFFE1F0E8),
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(color: Colors.green),
                ),
                child: Column(
                  children: [
                    const Text(
                      "Totale verdiensten",
                      style: TextStyle(color: Colors.black54),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      "SRD ${(earnings as num).toStringAsFixed(2)}",
                      style: const TextStyle(
                        fontSize: 28,
                        fontWeight: FontWeight.bold,
                        color: Color(0xFF15803D),
                      ),
                    ),
                    if (avgRating != null) ...[
                      const SizedBox(height: 8),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          const Icon(Icons.star, size: 18, color: Colors.amber),
                          const SizedBox(width: 4),
                          Text(
                            "${avgRating.toStringAsFixed(1)} ($ratingCount beoordelingen)",
                            style: const TextStyle(color: Colors.black54),
                          ),
                        ],
                      ),
                    ],
                  ],
                ),
              );
            },
          ),

          Expanded(
            child: StreamBuilder<QuerySnapshot>(
              stream: FirebaseFirestore.instance
                  .collection('rides')
                  .where('driverId', isEqualTo: driver.uid)
                  .snapshots(),
              builder: (context, snapshot) {
                if (snapshot.hasError) {
                  return Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Text(
                        "Kon ritten niet laden. Probeer opnieuw.",
                        textAlign: TextAlign.center,
                        style: const TextStyle(color: Colors.red),
                      ),
                    ),
                  );
                }

                if (!snapshot.hasData) {
                  return const Center(child: CircularProgressIndicator());
                }

                final rides = snapshot.data!.docs.toList()
                  ..sort((a, b) {
                    final aTime =
                        (a.data() as Map<String, dynamic>)['createdAt']
                            as Timestamp?;
                    final bTime =
                        (b.data() as Map<String, dynamic>)['createdAt']
                            as Timestamp?;
                    if (aTime == null || bTime == null) return 0;
                    return bTime.compareTo(aTime);
                  });

                if (rides.isEmpty) {
                  return const Center(child: Text("Geen ritten gevonden"));
                }

                return ListView.builder(
                  itemCount: rides.length,
                  itemBuilder: (context, index) {
                    final data = rides[index].data() as Map<String, dynamic>;
                    final statusValue = data['status'];
                    final price = statusValue == 'completed'
                        ? data['finalPrice']
                        : statusValue == 'cancelled'
                        ? (data['cancellationFee'] ?? 0)
                        : data['price'];
                    final priceLabel = price is num
                        ? 'SRD ${price.toStringAsFixed(2)}'
                        : '—';
                    final distanceKm = statusValue == 'completed'
                        ? data['liveDistanceKm']
                        : data['distanceKm'];
                    final status = data['status'] ?? '';

                    return Card(
                      margin: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 4,
                      ),
                      child: ListTile(
                        title: Text(
                          distanceKm != null
                              ? "Rit van ${(distanceKm as num).toStringAsFixed(1)} km"
                              : "Rit",
                        ),
                        subtitle: Text(switch (status) {
                          'completed' => 'Voltooid',
                          'cancelled' => 'Geannuleerd',
                          'accepted' => 'Geaccepteerd',
                          'arrived' => 'Gearriveerd',
                          'started' => 'Onderweg',
                          _ => 'In behandeling',
                        }),
                        trailing: Text(priceLabel),
                      ),
                    );
                  },
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}
