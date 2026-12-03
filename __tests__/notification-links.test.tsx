import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { NotificationLinkHandler } from '@/components/NotificationLinkHandler';
import { InvitationService } from '@/services/InvitationService';
import { readInvitationPush } from '@/lib/invitationPush';
import type { EventInvitation } from '@/types/calendar';

jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/InvitationService', () => {
  const InvitationService = jest.fn();
  InvitationService.prototype.get = jest.fn();
  return { InvitationService };
});
jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: jest.fn(() => ({
    remove: jest.fn(),
  })),
  getLastNotificationResponseAsync: jest.fn(),
  clearLastNotificationResponseAsync: jest.fn(),
}));
const push = jest.fn();
const invitationId = 'event_email%3Ab%2540example.com';
const response = (
  data: Record<string, unknown>,
  id = 'receipt',
): Notifications.NotificationResponse => ({
  actionIdentifier: 'default',
  notification: {
    date: Date.now(),
    request: {
      identifier: id,
      trigger: { type: 'push' },
      content: {
        title: 'Spackl',
        subtitle: null,
        body: 'An invitation changed.',
        categoryIdentifier: null,
        sound: null,
        data,
      },
    },
  },
});
const data = { kind: 'invitation', invitationId, recipientUid: 'B' };
const setAuth = (uid: string | null, initializing = false) =>
  jest.mocked(useAuth).mockReturnValue({
    user: uid ? { uid } : null,
    initializing,
  } as ReturnType<typeof useAuth>);

beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'android';
  jest.mocked(useRouter).mockReturnValue({
    push,
    back: jest.fn(),
    canGoBack: jest.fn(),
    replace: jest.fn(),
    navigate: jest.fn(),
    dismiss: jest.fn(),
    dismissTo: jest.fn(),
    dismissAll: jest.fn(),
    canDismiss: jest.fn(),
    setParams: jest.fn(),
    reload: jest.fn(),
    prefetch: jest.fn(),
  });
  setAuth('B');
  jest
    .mocked(Notifications.getLastNotificationResponseAsync)
    .mockResolvedValue(response(data));
  jest
    .mocked(InvitationService.prototype.get)
    .mockResolvedValue({ id: invitationId } as EventInvitation);
});

it('waits for auth restoration and re-fetches from the server before routing an exact document ID', async () => {
  setAuth(null, true);
  const screen = await render(<NotificationLinkHandler />);
  expect(push).not.toHaveBeenCalled();
  setAuth('B');
  await screen.rerender(<NotificationLinkHandler />);
  await waitFor(() =>
    expect(push).toHaveBeenCalledWith({
      pathname: '/invitation/[id]',
      params: { id: invitationId },
    }),
  );
  expect(InvitationService.prototype.get).toHaveBeenCalledWith(
    invitationId,
    true,
  );
  await waitFor(() =>
    expect(Notifications.clearLastNotificationResponseAsync).toHaveBeenCalled(),
  );
});

it('rejects malformed or wrong-account notification data without fetching or navigating', async () => {
  expect(() =>
    readInvitationPush({ ...data, invitationId: '../private/doc' }),
  ).toThrow();
  expect(() =>
    readInvitationPush({ kind: 'url', url: 'https://example.com' }),
  ).toThrow();
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  setAuth('A');
  const screen = await render(<NotificationLinkHandler />);
  await waitFor(() =>
    expect(screen.getByText(/belongs to another account/)).toBeTruthy(),
  );
  expect(InvitationService.prototype.get).not.toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
  log.mockRestore();
});

it('keeps offline failures visible and permits a fresh authorized retry', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  jest
    .mocked(InvitationService.prototype.get)
    .mockRejectedValueOnce(new Error('offline'));
  const screen = await render(<NotificationLinkHandler />);
  await waitFor(() => expect(screen.getByText('offline')).toBeTruthy());
  expect(push).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Retry Invitation'));
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  log.mockRestore();
});

it('discards an authorized fetch that completes after changing accounts', async () => {
  let resolve!: (value: EventInvitation | null) => void;
  jest.mocked(InvitationService.prototype.get).mockReturnValueOnce(
    new Promise((result) => {
      resolve = result;
    }),
  );
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const screen = await render(<NotificationLinkHandler />);
  await waitFor(() =>
    expect(InvitationService.prototype.get).toHaveBeenCalled(),
  );
  setAuth('A');
  await screen.rerender(<NotificationLinkHandler />);
  await act(async () => resolve({ id: invitationId } as EventInvitation));
  expect(push).not.toHaveBeenCalled();
  log.mockRestore();
});

it('opens a later update with the same tray identifier instead of treating it as an old tap', async () => {
  const initial = response(data);
  jest
    .mocked(Notifications.getLastNotificationResponseAsync)
    .mockResolvedValue(initial);
  await render(<NotificationLinkHandler />);
  await waitFor(() => expect(push).toHaveBeenCalledTimes(1));
  const updated = response(data);
  updated.notification.date = initial.notification.date + 1000;
  await act(async () => {
    jest
      .mocked(Notifications.addNotificationResponseReceivedListener)
      .mock.calls[0][0](updated);
  });
  await waitFor(() => expect(push).toHaveBeenCalledTimes(2));
});
