import React from 'react';
import { Text, PermissionsAndroid } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';
import { onAuthStateChanged, signInWithEmailAndPassword, reload, sendEmailVerification, User } from 'firebase/auth';
import { getDoc } from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { FIREBASE_AUTH } from '@/firebaseConfig';

jest.mock('@/firebaseConfig', () => ({
  FIREBASE_AUTH: { get currentUser() { return mockCurrentUser; } },
  FIREBASE_FIRESTORE: undefined,
}));
jest.mock('expo-device', () => ({ modelId: 'test-model', deviceName: 'Test device' }));
jest.mock('expo-constants', () => ({ appOwnership: 'expo' }));
jest.mock('firebase/firestore', () => ({
  getFirestore: jest.fn(),
  doc: jest.fn(),
  getDoc: jest.fn(async () => ({ exists: () => true })),
  getDocs: jest.fn(async () => ({ docs: [] })),
  collection: jest.fn(),
  query: jest.fn(),
  where: jest.fn(),
  setDoc: jest.fn(),
  updateDoc: jest.fn(),
}));

let authChanged: (user: User | null) => void;
let mockCurrentUser: User | null = null;
let authFailed: (error: Error) => void;
const unsubscribe = jest.fn();
let auth: ReturnType<typeof useAuth>;
const restoredUser: User = {
  uid: 'user-1', email: 'test@example.com', displayName: '', phoneNumber: null,
  photoURL: null, providerData: [], providerId: 'firebase', emailVerified: false,
  isAnonymous: false, metadata: {}, refreshToken: '', tenantId: null,
  delete: jest.fn(), getIdToken: jest.fn(), getIdTokenResult: jest.fn(),
  reload: jest.fn(), toJSON: jest.fn(),
};

function Consumer() {
  auth = useAuth();
  return <Text testID="session">{auth.initializing ? 'restoring' : auth.user?.uid || 'signed-out'}</Text>;
}

describe('AuthProvider', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCurrentUser = null;
    jest.mocked(onAuthStateChanged).mockImplementation((_auth, next, error) => {
      if (typeof next !== 'function' || !error) throw new Error('Expected auth callbacks');
      authChanged = next;
      authFailed = error;
      return unsubscribe;
    });
  });

  it('does not trust a cached JSON user before Firebase restores the session', async () => {
    jest.mocked(AsyncStorage.getItem).mockResolvedValue(JSON.stringify({ uid: 'stale-user' }));
    const screen = await render(<AuthProvider><Consumer /></AuthProvider>);
    expect(screen.getByTestId('session').props.children).toBe('restoring');
    expect(AsyncStorage.getItem).not.toHaveBeenCalled();

    await act(async () => authChanged(null));
    expect(screen.getByTestId('session').props.children).toBe('signed-out');
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith('user');
    await screen.unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('lets Firebase restore and clear a user without resubscribing on renders', async () => {
    const screen = await render(<AuthProvider><Consumer /></AuthProvider>);
    await act(async () => authChanged(restoredUser));
    expect(screen.getByTestId('session').props.children).toBe('user-1');
    expect(onAuthStateChanged).toHaveBeenCalledTimes(1);
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();

    await act(async () => authChanged(null));
    expect(screen.getByTestId('session').props.children).toBe('signed-out');
  });

  it('surfaces profile failures without discarding a valid Firebase session', async () => {
    jest.mocked(getDoc).mockRejectedValueOnce(new Error('offline'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    await render(<AuthProvider><Consumer /></AuthProvider>);
    await act(async () => authChanged(restoredUser));
    await waitFor(() => expect(auth.error).toContain('profile could not be updated'));
    expect(auth.user?.uid).toBe('user-1');
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('settles initialization and reports auth restoration errors', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    await render(<AuthProvider><Consumer /></AuthProvider>);
    await act(async () => authFailed(new Error('restore failed')));
    expect(auth.initializing).toBe(false);
    expect(auth.user).toBeNull();
    expect(auth.error).toContain('Could not restore your session');
    log.mockRestore();
  });

  it('signs in without requesting phone or contact permissions and waits for Firebase identity', async () => {
    const permissions = jest.spyOn(PermissionsAndroid, 'requestMultiple');
    await render(<AuthProvider><Consumer /></AuthProvider>);
    await act(async () => authChanged(null));
    await act(async () => auth.signIn('test@example.com', 'password'));
    expect(signInWithEmailAndPassword).toHaveBeenCalledWith(FIREBASE_AUTH, 'test@example.com', 'password');
    expect(auth.user).toBeNull();
    expect(permissions).not.toHaveBeenCalled();
    permissions.mockRestore();
  });

  it('rejects unavailable Google sign-in instead of reporting success', async () => {
    await render(<AuthProvider><Consumer /></AuthProvider>);
    await act(async () => authChanged(null));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => {
      await expect(auth.signInWithGoogle()).rejects.toThrow('development build');
    });
    expect(auth.error).toContain('development build');
    expect(auth.loading).toBe(false);
    log.mockRestore();
  });

  it('refreshes auth claims after verification and notifies consumers even when the User object is unchanged', async () => {
    await render(<AuthProvider><Consumer /></AuthProvider>);
    mockCurrentUser = restoredUser;
    await act(async () => authChanged(restoredUser));
    const revision = auth.identityRevision;
    await act(async () => auth.sendVerificationEmail());
    expect(sendEmailVerification).toHaveBeenCalledWith(restoredUser);
    await act(async () => auth.refreshIdentity());
    expect(reload).toHaveBeenCalledWith(restoredUser);
    expect(restoredUser.getIdToken).toHaveBeenCalledWith(true);
    expect(auth.identityRevision).toBeGreaterThan(revision);
    expect(auth.user).toBe(restoredUser);
  });
});
