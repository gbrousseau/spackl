import React from 'react';
import { Text, Platform } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';
import { useAuth } from '@/context/AuthContext';
import { NotificationProvider, useNotifications } from '@/context/NotificationContext';
import { NotificationPreferences, NotificationService } from '@/services/NotificationService';

jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/NotificationService', () => {
  const NotificationService = jest.fn();
  NotificationService.prototype.initialize = jest.fn();
  return { NotificationService };
});

const preferences: NotificationPreferences = {
  pushEnabled: true, eventReminders: true, reminderTimes: [30],
  soundEnabled: true, vibrationEnabled: true, lastUpdated: new Date(),
};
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
    jest.mocked(useAuth).mockReturnValue({ user: { uid: 'user-1' } } as ReturnType<typeof useAuth>);
    jest.mocked(NotificationService.prototype.initialize).mockResolvedValue(preferences);
  });
  afterEach(() => { Platform.OS = originalOS; });

  it('initializes once per user instead of on every preferences render', async () => {
    const screen = await render(<NotificationProvider><Consumer /></NotificationProvider>);
    await waitFor(() => expect(notifications.isEnabled).toBe(true));
    await screen.rerender(<NotificationProvider><Consumer /></NotificationProvider>);
    expect(NotificationService).toHaveBeenCalledTimes(1);
    expect(NotificationService.prototype.initialize).toHaveBeenCalledTimes(1);
  });

  it('discards an initialization that finishes after sign-out', async () => {
    let resolve!: (prefs: NotificationPreferences) => void;
    jest.mocked(NotificationService.prototype.initialize).mockReturnValueOnce(
      new Promise(result => { resolve = result; })
    );
    const screen = await render(<NotificationProvider><Consumer /></NotificationProvider>);
    jest.mocked(useAuth).mockReturnValue({ user: null } as ReturnType<typeof useAuth>);
    await screen.rerender(<NotificationProvider><Consumer /></NotificationProvider>);
    await act(async () => resolve(preferences));
    expect(notifications.isEnabled).toBe(false);
    expect(notifications.eventRemindersEnabled).toBe(false);
    expect(notifications.loading).toBe(false);
  });

  it('reports an initialization failure', async () => {
    jest.mocked(NotificationService.prototype.initialize).mockRejectedValueOnce(new Error('offline'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    await render(<NotificationProvider><Consumer /></NotificationProvider>);
    await waitFor(() => expect(notifications.loading).toBe(false));
    expect(notifications.error).toBe('Failed to initialize notifications');
    expect(log).toHaveBeenCalled();
    log.mockRestore();
  });
});
