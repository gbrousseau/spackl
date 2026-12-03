import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { FIREBASE_AUTH } from '@/firebaseConfig';

export const androidPushConfigured =
  process.env.EXPO_PUBLIC_ANDROID_PUSH_ENABLED === 'true';
const registrationMarker = 'spackl_push_registered';
let epoch = 0;
let pending: Promise<unknown> = Promise.resolve();

function serialized<T>(work: () => Promise<T>): Promise<T> {
  const result = pending.then(work);
  pending = result.catch(() => {});
  return result;
}

async function updateRegistration(token: string, enabled: boolean) {
  const result = await httpsCallable<
    { token: string; enabled: boolean },
    { enabled: boolean }
  >(
    getFunctions(FIREBASE_AUTH.app),
    'setPushDevice',
  )({ token, enabled });
  if (result.data?.enabled !== enabled)
    throw new Error(
      'The server did not confirm the requested push setting. Retry notification setup.',
    );
}

async function nativeToken(): Promise<string> {
  await Notifications.setNotificationChannelAsync('invitations', {
    name: 'Invitations',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  const token = await Notifications.getDevicePushTokenAsync();
  if (token.type !== 'android' || typeof token.data !== 'string' || !token.data)
    throw new Error('Android push registration returned an invalid token.');
  return token.data;
}

export class PushSessionChangedError extends Error {}

export class PushRegistrationService {
  private readonly session = epoch;
  private disposed = false;
  constructor(private readonly uid: string) {}

  private key() {
    return `spackl_push_${encodeURIComponent(this.uid)}`;
  }
  private check() {
    if (
      this.disposed ||
      this.session !== epoch ||
      FIREBASE_AUTH.currentUser?.uid !== this.uid
    )
      throw new PushSessionChangedError(
        'Your account changed. Retry notification setup.',
      );
  }
  dispose() {
    this.disposed = true;
  }
  activate() {
    this.disposed = false;
  }

  initialize(): Promise<boolean> {
    return serialized(async () => {
      this.check();
      if (Platform.OS !== 'android') return false;
      if (!androidPushConfigured) {
        if (await AsyncStorage.getItem(registrationMarker))
          await this.unregister();
        return false;
      }
      const saved = await AsyncStorage.getItem(this.key());
      if (saved !== null && saved !== 'true' && saved !== 'false')
        throw new Error(
          'Invalid notification settings. Turn notifications off, then enable them again.',
        );
      this.check();
      const enabled = saved === 'true';
      if (!enabled) {
        await this.unregister();
        return false;
      }
      const permission = await Notifications.getPermissionsAsync();
      this.check();
      if (permission.status !== 'granted') {
        await this.unregister();
        return false;
      }
      await this.register();
      return true;
    });
  }

  private async register(token?: string) {
    this.check();
    const value = token ?? (await nativeToken());
    this.check();
    // Keep cleanup discoverable even if a network write succeeds after its caller disconnects.
    await AsyncStorage.setItem(registrationMarker, 'true');
    this.check();
    await updateRegistration(value, true);
    this.check();
  }

  private async unregister() {
    const token = await nativeToken();
    this.check();
    await AsyncStorage.setItem(registrationMarker, 'true');
    this.check();
    await updateRegistration(token, false);
    await AsyncStorage.removeItem(registrationMarker);
  }

  setEnabled(enabled: boolean): Promise<boolean> {
    return serialized(async () => {
      this.check();
      if (Platform.OS !== 'android' || !androidPushConfigured)
        throw new Error(
          'Android push is not configured in this build. Server deployment and a configured Android build are required.',
        );
      if (enabled) {
        await Notifications.setNotificationChannelAsync('invitations', {
          name: 'Invitations',
          importance: Notifications.AndroidImportance.DEFAULT,
        });
        this.check();
        const existing = await Notifications.getPermissionsAsync();
        const permission =
          existing.status === 'granted'
            ? existing
            : await Notifications.requestPermissionsAsync();
        this.check();
        if (permission.status !== 'granted')
          throw new Error(
            'Allow notifications in Android Settings before enabling invitation alerts.',
          );
        await AsyncStorage.setItem(this.key(), 'true');
        await this.register();
      } else {
        this.check();
        await AsyncStorage.setItem(this.key(), 'false');
        await this.unregister();
      }
      this.check();
      return enabled;
    });
  }

  refreshToken(token: string): Promise<void> {
    return serialized(async () => {
      this.check();
      if (
        androidPushConfigured &&
        Platform.OS === 'android' &&
        (await AsyncStorage.getItem(this.key())) === 'true'
      ) {
        const permission = await Notifications.getPermissionsAsync();
        this.check();
        if (permission.status === 'granted') await this.register(token);
        else await this.unregister();
      }
    });
  }
}

export async function detachPushBeforeSignOut(): Promise<void> {
  epoch++;
  await serialized(async () => {
    if (
      Platform.OS !== 'android' ||
      !(await AsyncStorage.getItem(registrationMarker))
    )
      return;
    try {
      await updateRegistration(await nativeToken(), false);
      await AsyncStorage.removeItem(registrationMarker);
    } catch (error) {
      throw new Error(
        "Could not disable this phone's push registration. Reconnect and retry signing out.",
        { cause: error },
      );
    }
  });
}
