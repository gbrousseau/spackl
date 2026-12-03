import React from 'react';
import { Text, Platform } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';
import { useAuth } from '@/context/AuthContext';
import {
  NotificationProvider,
  useNotifications,
} from '@/context/NotificationContext';
import { PushRegistrationService } from '@/services/PushRegistrationService';

jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  addPushTokenListener: jest.fn(() => ({ remove: jest.fn() })),
}));
jest.mock('@/services/PushRegistrationService', () => {
  const PushRegistrationService = jest.fn();
  PushRegistrationService.prototype.initialize = jest.fn();
  PushRegistrationService.prototype.activate = jest.fn();
  PushRegistrationService.prototype.dispose = jest.fn();
  PushRegistrationService.prototype.setEnabled = jest.fn();
  return { PushRegistrationService, androidPushConfigured: true };
});

let notifications: ReturnType<typeof useNotifications>;
function Consumer() {
  notifications = useNotifications();
  return <Text>{String(notifications.isEnabled)}</Text>;
}

describe('NotificationProvider', () => {
  const originalOS = Platform.OS;
  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'android';
    jest
      .mocked(useAuth)
      .mockReturnValue({ user: { uid: 'user-1' } } as ReturnType<
        typeof useAuth
      >);
    jest
      .mocked(PushRegistrationService.prototype.initialize)
      .mockResolvedValue(true);
  });
  afterEach(() => {
    Platform.OS = originalOS;
  });

  it('initializes once per user instead of on every preferences render', async () => {
    const screen = await render(
      <NotificationProvider>
        <Consumer />
      </NotificationProvider>,
    );
    await waitFor(() => expect(notifications.isEnabled).toBe(true));
    await screen.rerender(
      <NotificationProvider>
        <Consumer />
      </NotificationProvider>,
    );
    expect(PushRegistrationService).toHaveBeenCalledTimes(1);
    expect(PushRegistrationService.prototype.initialize).toHaveBeenCalledTimes(
      1,
    );
  });

  it('discards an initialization that finishes after sign-out', async () => {
    let resolve!: (enabled: boolean) => void;
    jest
      .mocked(PushRegistrationService.prototype.initialize)
      .mockReturnValueOnce(
        new Promise((result) => {
          resolve = result;
        }),
      );
    const screen = await render(
      <NotificationProvider>
        <Consumer />
      </NotificationProvider>,
    );
    jest
      .mocked(useAuth)
      .mockReturnValue({ user: null } as ReturnType<typeof useAuth>);
    await screen.rerender(
      <NotificationProvider>
        <Consumer />
      </NotificationProvider>,
    );
    await act(async () => resolve(true));
    expect(notifications.isEnabled).toBe(false);
    expect(notifications.eventRemindersEnabled).toBe(false);
    expect(notifications.loading).toBe(false);
  });

  it('reports an initialization failure', async () => {
    jest
      .mocked(PushRegistrationService.prototype.initialize)
      .mockRejectedValueOnce(new Error('offline'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    await render(
      <NotificationProvider>
        <Consumer />
      </NotificationProvider>,
    );
    await waitFor(() => expect(notifications.loading).toBe(false));
    expect(notifications.error).toBe('Failed to initialize notifications');
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });

  it('ignores a toggle that completes after switching accounts', async () => {
    let resolve!: (enabled: boolean) => void;
    jest
      .mocked(PushRegistrationService.prototype.setEnabled)
      .mockReturnValueOnce(
        new Promise((result) => {
          resolve = result;
        }),
      );
    const screen = await render(
      <NotificationProvider>
        <Consumer />
      </NotificationProvider>,
    );
    await waitFor(() => expect(notifications.isEnabled).toBe(true));
    let toggle!: Promise<void>;
    await act(async () => {
      toggle = notifications.toggleNotifications();
    });
    jest
      .mocked(useAuth)
      .mockReturnValue({ user: { uid: 'user-2' } } as ReturnType<
        typeof useAuth
      >);
    await screen.rerender(
      <NotificationProvider>
        <Consumer />
      </NotificationProvider>,
    );
    await waitFor(() => expect(notifications.isEnabled).toBe(true));
    await act(async () => {
      resolve(false);
      await toggle;
    });
    expect(notifications.isEnabled).toBe(true);
    expect(notifications.loading).toBe(false);
  });
});
