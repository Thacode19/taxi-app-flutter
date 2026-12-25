import 'package:firebase_auth/firebase_auth.dart';
import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/foundation.dart';

class AuthService {
  final FirebaseAuth _auth = FirebaseAuth.instance;
  final FirebaseFirestore _firestore = FirebaseFirestore.instance;

  // =========================
  // Current User
  // =========================
  User? get currentUser => _auth.currentUser;

  // Email verification is separate from creating the account/profile.
  Future<void> sendVerificationEmail() async {
    final user = _auth.currentUser;
    if (user == null) {
      throw StateError('Log eerst in.');
    }
    await _auth.setLanguageCode('nl');
    await user.reload();
    final refreshedUser = _auth.currentUser;
    if (refreshedUser == null || refreshedUser.uid != user.uid) {
      throw StateError('Log opnieuw in.');
    }
    if (!refreshedUser.emailVerified) {
      await refreshedUser.sendEmailVerification();
    }
  }

  Future<bool> refreshEmailVerification() async {
    final user = _auth.currentUser;
    if (user == null) throw StateError('Log eerst in.');
    await user.reload();
    final refreshedUser = _auth.currentUser;
    if (refreshedUser == null || refreshedUser.uid != user.uid) {
      throw StateError('Log opnieuw in.');
    }
    if (refreshedUser.emailVerified) {
      await refreshedUser.getIdToken(true);
    }
    return refreshedUser.emailVerified;
  }

  Future<void> sendPasswordReset(String email) async {
    await _auth.setLanguageCode('nl');
    try {
      await _auth.sendPasswordResetEmail(email: email.trim());
    } on FirebaseAuthException catch (e) {
      // Do not disclose whether an address is registered.
      if (e.code != 'user-not-found') rethrow;
    }
  }

  // =========================
  // Register Passenger
  // =========================
  Future<String?> registerPassenger({
    required String name,
    required String phone,
    required String email,
    required String password,
  }) async {
    try {
      final credential = await _auth.createUserWithEmailAndPassword(
        email: email.trim(),
        password: password.trim(),
      );

      final uid = credential.user!.uid;

      await _firestore.collection('users').doc(uid).set({
        'name': name.trim(),
        'phone': phone.trim(),
        'email': email.trim(),
        'role': 'passenger',
        'activeRideId': null,
        'createdAt': FieldValue.serverTimestamp(),
      });
      debugPrint('REGISTER DEBUG: Firestore write completed');
      return null; // success
    } on FirebaseAuthException catch (e) {
      return e.message;
    } catch (e) {
      return e.toString();
    }
  }

  Future<String?> registerDriver({
    required String name,
    required String email,
    required String password,
    required String phone,
    required String vehicle,
    required String licenseNumber,
    required String plateNumber,
  }) async {
    try {
      final cred = await _auth.createUserWithEmailAndPassword(
        email: email,
        password: password,
      );

      await _firestore.collection('users').doc(cred.user!.uid).set({
        'uid': cred.user!.uid,
        'name': name,
        'email': email,
        'phone': phone.trim(),
        'role': 'driver',
        'vehicle': vehicle,
        'licenseNumber': licenseNumber,
        'plateNumber': plateNumber,
        'verificationStatus': 'pending', // pending | approved | rejected
        'isOnline': false,
        'earnings': 0,
        'createdAt': FieldValue.serverTimestamp(),
        'isActive': false,
        'activeRideId': null,
        'ratingSum': 0,
        'ratingCount': 0,
      });

      return null;
    } catch (e) {
      return e.toString();
    }
  }

  // =========================
  // Login
  // =========================
  Future<String?> login({
    required String email,
    required String password,
  }) async {
    try {
      await _auth.signInWithEmailAndPassword(
        email: email.trim(),
        password: password.trim(),
      );

      return null; // success
    } on FirebaseAuthException catch (e) {
      return e.message;
    } catch (e) {
      return e.toString();
    }
  }

  // =========================
  // Logout
  // =========================
  Future<void> logout() async {
    await _auth.signOut();
  }

  // =========================
  // Get User Role
  // =========================
  Future<String?> getUserRole() async {
    try {
      final uid = currentUser?.uid;
      if (uid == null) return null;

      final doc = await _firestore.collection('users').doc(uid).get();

      if (!doc.exists) return null;

      return doc['role'];
    } catch (e) {
      return null;
    }
  }
}
