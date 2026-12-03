import { createContext, useContext, useState, useEffect } from 'react';
import {
  User,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithCredential,
  sendEmailVerification,
  reload,
} from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { FIREBASE_AUTH, FIREBASE_FIRESTORE } from '@/firebaseConfig';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { detachPushBeforeSignOut } from '@/services/PushRegistrationService';

const isExpoGo = Constants.appOwnership === 'expo';
let googleSignInConfigured = false;

const getGoogleSignInModule = (): typeof import('@react-native-google-signin/google-signin') | null => {
  if (isExpoGo) return null;

  try {
    // Expo Go does not include this native module.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@react-native-google-signin/google-signin');
  } catch (error) {
    console.error('Google Sign-In native module could not be loaded:', error);
    return null;
  }
};

const deviceInfo = {
  platform: Platform.OS,
  model: Device.modelId || Device.deviceName || 'Unknown Device',
};

type AuthContextType = {
  user: User | null;
  deviceInfo: typeof deviceInfo;
  initializing: boolean;
  signUp: (email: string, password: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  loading: boolean;
  error: string | null;
  clearError: () => void;
  identityRevision: number;
  sendVerificationEmail: () => Promise<void>;
  refreshIdentity: () => Promise<User>;
};

export const AuthContext = createContext<AuthContextType>({
  user: null,
  deviceInfo,
  initializing: true,
  signUp: async () => {},
  signIn: async () => {},
  signInWithGoogle: async () => {},
  signOut: async () => {},
  loading: true,
  error: null,
  clearError: () => {},
  identityRevision: 0,
  sendVerificationEmail: async () => {},
  refreshIdentity: async () => { throw new Error('Sign in before verifying your email.'); },
});

async function saveUserProfile(user: User) {
  const userRef = doc(FIREBASE_FIRESTORE, 'users', user.uid);
  const userDoc = await getDoc(userRef);
  const profile = {
    schemaVersion: 2,
    email: user.email,
    displayName: user.displayName || '',
    phoneNumber: user.phoneNumber || '',
    photoURL: user.photoURL || '',
    lastLogin: new Date(),
    deviceInfo,
  };

  if (userDoc.exists()) {
    await updateDoc(userRef, profile);
  } else {
    await setDoc(userRef, {
      ...profile,
      createdAt: new Date(),
      settings: { notifications: true, darkMode: false },
    });
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [identityRevision, setIdentityRevision] = useState(0);

  useEffect(() => {
    let active = true;
    let currentUid: string | undefined;

    // Firebase persistence is authoritative; discard the old JSON session cache.
    Promise.all([
      AsyncStorage.removeItem('user'),
      AsyncStorage.removeItem('deviceInfo'),
    ]).catch(error => {
      console.error('Error clearing legacy session cache:', error);
      if (active) setError('Could not clear the previous session cache. Please restart the app.');
    });

    const unsubscribe = onAuthStateChanged(FIREBASE_AUTH, nextUser => {
      if (!active) return;
      currentUid = nextUser?.uid;
      setUser(nextUser);
      setIdentityRevision((value) => value + 1);
      setError(null);
      setInitializing(false);

      if (nextUser) {
        saveUserProfile(nextUser).catch(error => {
          console.error('Error saving user profile:', error);
          if (active && currentUid === nextUser.uid) {
            setError('You are signed in, but your profile could not be updated. Please check your connection and sign in again.');
          }
        });
      }
    }, error => {
      console.error('Error restoring authentication:', error);
      if (active) {
        setUser(null);
        setInitializing(false);
        setError('Could not restore your session. Please sign in again.');
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signUp = async (email: string, password: string) => {
    setError(null);
    setPending(true);
    try {
      await createUserWithEmailAndPassword(FIREBASE_AUTH, email, password);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Failed to create account');
      throw error;
    } finally {
      setPending(false);
    }
  };

  const refreshIdentity = async (): Promise<User> => {
    const current = FIREBASE_AUTH.currentUser;
    if (!current) throw new Error('Sign in before verifying your email.');
    try {
      await reload(current);
      await current.getIdToken(true);
      if (FIREBASE_AUTH.currentUser?.uid !== current.uid)
        throw new Error('Your account changed. Please try again.');
      setUser(current);
      setIdentityRevision((value) => value + 1);
      return current;
    } catch (error) {
      console.error('Error refreshing verified identity:', error);
      setError(error instanceof Error ? error.message : 'Could not refresh email verification.');
      throw error;
    }
  };

  const sendVerificationEmail = async () => {
    const current = FIREBASE_AUTH.currentUser;
    if (!current) throw new Error('Sign in before verifying your email.');
    try {
      await sendEmailVerification(current);
    } catch (error) {
      console.error('Error sending verification email:', error);
      setError(error instanceof Error ? error.message : 'Could not send verification email.');
      throw error;
    }
  };

  const signIn = async (email: string, password: string) => {
    setError(null);
    setPending(true);
    try {
      await signInWithEmailAndPassword(FIREBASE_AUTH, email, password);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Failed to sign in');
      throw error;
    } finally {
      setPending(false);
    }
  };

  const signInWithGoogle = async () => {
    setError(null);
    setPending(true);
    try {
      const googleSignIn = getGoogleSignInModule();
      if (!googleSignIn) {
        throw new Error('Google Sign-In requires an installed development build. Expo Go is not supported.');
      }
      const { GoogleSignin } = googleSignIn;
      if (!googleSignInConfigured) {
        GoogleSignin.configure({
          webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID,
          iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID,
        });
        googleSignInConfigured = true;
      }

      if (Platform.OS === 'android') {
        await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      }
      const result = await GoogleSignin.signIn();
      if (result.type !== 'success') {
        throw new Error('Google sign in was cancelled.');
      }
      if (!result.data.idToken) {
        throw new Error('Google Sign-In did not return an ID token. Check the Google client ID configuration.');
      }
      await signInWithCredential(FIREBASE_AUTH, GoogleAuthProvider.credential(result.data.idToken));
    } catch (error) {
      console.error('Google sign in error:', error);
      setError(error instanceof Error ? error.message : 'Failed to sign in with Google');
      throw error;
    } finally {
      setPending(false);
    }
  };

  const signOut = async () => {
    setError(null);
    setPending(true);
    try {
      const usedGoogle = user?.providerData.some(provider => provider.providerId === 'google.com');
      await detachPushBeforeSignOut();
      await firebaseSignOut(FIREBASE_AUTH);
      if (usedGoogle) {
        const googleSignIn = getGoogleSignInModule();
        if (!googleSignIn) {
          throw new Error('Signed out of Firebase, but Google Sign-In is unavailable for cleanup.');
        }
        await googleSignIn.GoogleSignin.signOut();
      }
    } catch (error) {
      console.error('Sign out error:', error);
      setError(error instanceof Error ? error.message : 'Failed to sign out');
    } finally {
      setPending(false);
    }
  };

  return (
    <AuthContext.Provider value={{
      user,
      deviceInfo,
      initializing,
      signUp,
      signIn,
      signInWithGoogle,
      signOut,
      loading: initializing || pending,
      error,
      clearError: () => setError(null),
      identityRevision,
      sendVerificationEmail,
      refreshIdentity,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
