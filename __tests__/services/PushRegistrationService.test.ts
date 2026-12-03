import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { waitFor } from '@testing-library/react-native';
import type { PushRegistrationService } from '@/services/PushRegistrationService';

const mockAuth = { app: {}, currentUser: { uid: 'A' } };
const mockRegister = jest.fn();
jest.mock('@/firebaseConfig', () => ({ FIREBASE_AUTH: mockAuth }));
jest.mock('firebase/functions', () => ({
  getFunctions: jest.fn(),
  httpsCallable: () => mockRegister,
}));
jest.mock('expo-notifications', () => ({
  getDevicePushTokenAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  AndroidImportance: { DEFAULT: 3 },
  PermissionStatus: { GRANTED: 'granted', DENIED: 'denied' },
}));

let Push: typeof import('@/services/PushRegistrationService');
let service: PushRegistrationService;
const memory = new Map<string, string>();
beforeAll(() => {
  process.env.EXPO_PUBLIC_ANDROID_PUSH_ENABLED = 'true';
  Push = jest.requireActual<
    typeof import('@/services/PushRegistrationService')
  >('@/services/PushRegistrationService');
});
beforeEach(() => {
  jest.clearAllMocks();
  memory.clear();
  Platform.OS = 'android';
  mockAuth.currentUser = { uid: 'A' };
  service = new Push.PushRegistrationService('A');
  jest
    .mocked(AsyncStorage.getItem)
    .mockImplementation(async (key) => memory.get(key) ?? null);
  jest.mocked(AsyncStorage.setItem).mockImplementation(async (key, value) => {
    memory.set(key, value);
  });
  jest.mocked(AsyncStorage.removeItem).mockImplementation(async (key) => {
    memory.delete(key);
  });
  jest
    .mocked(Notifications.getDevicePushTokenAsync)
    .mockResolvedValue({ type: 'android', data: 'native-token' });
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({
    status: Notifications.PermissionStatus.GRANTED,
    granted: true,
    canAskAgain: true,
    expires: 'never',
  });
  mockRegister.mockImplementation(async ({ enabled }) => ({
    data: { enabled },
  }));
});

it('does not inherit legacy account-global or cloud preferences', async () => {
  memory.set(
    '@notification_preferences',
    JSON.stringify({ pushEnabled: true }),
  );
  expect(await service.initialize()).toBe(false);
  expect(mockRegister).toHaveBeenCalledWith({
    token: 'native-token',
    enabled: false,
  });
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
});

it('registers only after explicit permission and unregisters before sign-out', async () => {
  expect(await service.setEnabled(true)).toBe(true);
  expect(memory.get('spackl_push_A')).toBe('true');
  expect(mockRegister).toHaveBeenLastCalledWith({
    token: 'native-token',
    enabled: true,
  });
  await Push.detachPushBeforeSignOut();
  expect(mockRegister).toHaveBeenLastCalledWith({
    token: 'native-token',
    enabled: false,
  });
  expect(memory.has('spackl_push_registered')).toBe(false);
  expect(memory.get('spackl_push_A')).toBe('true');
  await expect(service.refreshToken('late-token')).rejects.toThrow(
    Push.PushSessionChangedError,
  );
});

it('surfaces denied permission without saving an enabled preference', async () => {
  const permission = {
    status: Notifications.PermissionStatus.DENIED,
    granted: false,
    canAskAgain: false,
    expires: 'never' as const,
  };
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue(permission);
  jest
    .mocked(Notifications.requestPermissionsAsync)
    .mockResolvedValue(permission);
  await expect(service.setEnabled(true)).rejects.toThrow('Allow notifications');
  expect(mockRegister).not.toHaveBeenCalled();
  expect(memory.get('spackl_push_A')).toBeUndefined();
});

it('keeps cleanup pending and rejects sign-out if server revocation fails', async () => {
  await service.setEnabled(true);
  mockRegister.mockRejectedValueOnce(new Error('offline'));
  await expect(Push.detachPushBeforeSignOut()).rejects.toThrow(
    'Reconnect and retry signing out',
  );
  expect(memory.get('spackl_push_registered')).toBe('true');
});

it('serializes an in-flight registration before a new account cleans up the phone', async () => {
  let resolve!: (value: { data: { enabled: boolean } }) => void;
  mockRegister.mockReturnValueOnce(
    new Promise<{ data: { enabled: boolean } }>((result) => {
      resolve = result;
    }),
  );
  const enabled = expect(service.setEnabled(true)).rejects.toThrow(
    Push.PushSessionChangedError,
  );
  await waitFor(() => expect(mockRegister).toHaveBeenCalledTimes(1));
  mockAuth.currentUser = { uid: 'B' };
  const next = new Push.PushRegistrationService('B').initialize();
  resolve({ data: { enabled: true } });
  await enabled;
  expect(await next).toBe(false);
  expect(mockRegister.mock.calls.map(([input]) => input.enabled)).toEqual([
    true,
    false,
  ]);
  expect(memory.get('spackl_push_B')).toBeUndefined();
});

it('reports storage errors rather than replacing them with defaults', async () => {
  jest
    .mocked(AsyncStorage.getItem)
    .mockRejectedValueOnce(new Error('storage unavailable'));
  await expect(service.initialize()).rejects.toThrow('storage unavailable');
});

it('rotates tokens only for an opted-in, active session', async () => {
  await service.refreshToken('ignored');
  expect(mockRegister).not.toHaveBeenCalled();
  await service.setEnabled(true);
  await service.refreshToken('rotated');
  expect(mockRegister).toHaveBeenLastCalledWith({
    token: 'rotated',
    enabled: true,
  });
  service.dispose();
  await expect(service.refreshToken('stale')).rejects.toThrow(
    Push.PushSessionChangedError,
  );
});

it('does not re-enable a failed opt-out when a token refresh arrives', async () => {
  await service.setEnabled(true);
  mockRegister.mockRejectedValueOnce(new Error('offline'));
  await expect(service.setEnabled(false)).rejects.toThrow('offline');
  mockRegister.mockClear();
  await service.refreshToken('refreshed');
  expect(mockRegister).not.toHaveBeenCalled();
  expect(memory.get('spackl_push_A')).toBe('false');
});
