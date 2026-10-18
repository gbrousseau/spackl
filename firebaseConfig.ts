// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { initializeAuth, getAuth } from "firebase/auth";
import { getStorage } from "firebase/storage";
import { getFirestore } from "firebase/firestore";
import { Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Firebase Configuration
 * Loads credentials from environment variables (EXPO_PUBLIC_FIREBASE_*)
 * defined in .env file. This ensures secrets are not hardcoded in source code.
 * 
 * Required env vars:
 * - EXPO_PUBLIC_FIREBASE_API_KEY
 * - EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN (optional, defaults to projectId.firebaseapp.com)
 * - EXPO_PUBLIC_FIREBASE_PROJECT_ID
 * - EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET
 * - EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID
 * - EXPO_PUBLIC_FIREBASE_APP_ID
 */

const firebaseConfig = {
    apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN || `${process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID}.firebaseapp.com`,
    projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};

// Validate required Firebase config is present
if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
  throw new Error(
    'Firebase configuration incomplete. Ensure EXPO_PUBLIC_FIREBASE_API_KEY and EXPO_PUBLIC_FIREBASE_PROJECT_ID are set in .env file.'
  );
}

// Initialize Firebase
export const FIREBASE_APP = initializeApp(firebaseConfig);
function initializeFirebaseAuth() {
  if (Platform.OS === "web") return getAuth(FIREBASE_APP);

  try {
    return initializeAuth(FIREBASE_APP, {
      persistence: require("firebase/auth").getReactNativePersistence(AsyncStorage),
    });
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "auth/already-initialized") {
      return getAuth(FIREBASE_APP);
    }
    throw error;
  }
}

export const FIREBASE_AUTH = initializeFirebaseAuth();
export const FIREBASE_STORAGE = getStorage(FIREBASE_APP);
export const FIREBASE_FIRESTORE = getFirestore(FIREBASE_APP);