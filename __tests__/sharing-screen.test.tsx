import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import SharingScreen from '@/app/sharing';
import { AvailabilityService, privateBusyBlocksEnabled } from '@/services/AvailabilityService';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
  useFocusEffect: (callback: () => (() => void) | undefined) => {
    const React = jest.requireActual('react');
    React.useEffect(callback, [callback]);
  },
}));
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'owner', emailVerified: true } }),
}));
jest.mock('@/context/ContactsContext', () => ({
  useContacts: () => ({ contacts: [{ id: 'local-friend', userId: 'friend', name: 'Friend' }] }),
}));
jest.mock('@/context/ThemeContext', () => ({ useTheme: () => ({ isDark: false }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('@/services/AvailabilityService');
const mockSetAutomatic = jest.fn().mockResolvedValue(undefined);
let mockSyncSettings: { enabled: boolean; calendarIds: string[]; confirmed: boolean };
jest.mock('@/context/SyncContext', () => ({
  useSync: () => ({
    settings: mockSyncSettings, syncing: false, error: null,
    lastSynced: null, publish: async (ids: string[]) => {
      await mockService.publish(ids);
      mockSyncSettings = { ...mockSyncSettings, calendarIds: ids, confirmed: true };
    },
    setAutomatic: mockSetAutomatic, syncNow: jest.fn().mockResolvedValue(true),
  }),
}));

const mockService = {
  calendars: jest.fn().mockResolvedValue([{ id: 'work', title: 'Work' }, { id: 'personal', title: 'Personal' }]),
  selectedCalendars: jest.fn().mockResolvedValue([]),
  privateSchedule: jest.fn().mockResolvedValue({ revision: 0, blocks: [] }),
  grants: jest.fn().mockResolvedValue([]),
  publish: jest.fn().mockResolvedValue(undefined),
  share: jest.fn().mockResolvedValue(undefined),
  revoke: jest.fn().mockResolvedValue(undefined),
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(privateBusyBlocksEnabled).mockReturnValue(false);
  mockSyncSettings = { enabled: false, calendarIds: [], confirmed: false };
  mockSetAutomatic.mockImplementation(async (enabled: boolean) => {
    mockSyncSettings = { ...mockSyncSettings, enabled };
  });
  (AvailabilityService as jest.Mock).mockImplementation(() => mockService);
});

it('allows an explicit switch to blocks-only when phone calendars are unavailable', async () => {
  jest.mocked(privateBusyBlocksEnabled).mockReturnValue(true);
  mockService.selectedCalendars.mockResolvedValueOnce(['work']);
  mockService.calendars.mockRejectedValueOnce(new Error('Calendar access denied.'));
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const screen = await render(<SharingScreen />);
    await fireEvent.press(screen.getByText('Use private blocks only (no phone calendars)'));
    await fireEvent.press(screen.getByText('Publish / Refresh Availability'));
    expect(alert.mock.lastCall?.[1]).toContain('whole published window as free');
    expect(mockService.publish).not.toHaveBeenCalled();
    await act(async () => alert.mock.lastCall?.[2]?.find((button) => button.text === 'Publish')?.onPress?.());
    expect(mockService.publish).toHaveBeenCalledWith([]);
  } finally { alert.mockRestore(); log.mockRestore(); }
});

it('requires publication on this phone even when calendars were already selected in the cloud', async () => {
  mockService.selectedCalendars.mockResolvedValueOnce(['work']);
  const screen = await render(<SharingScreen />);
  expect(mockService.publish).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Automatic availability updates').props.value).toBe(false);
  expect(screen.getByText(/First use Publish \/ Refresh Availability above/)).toBeTruthy();
  expect(screen.getByText('Saved calendars on this phone: 0')).toBeTruthy();
  expect(screen.getByLabelText('Automatic availability updates')).toBeDisabled();
  expect(mockSetAutomatic).not.toHaveBeenCalled();
});

it('allows explicit opt-in when this phone already has a published selection', async () => {
  mockSyncSettings = { enabled: false, calendarIds: ['work'], confirmed: true };
  const screen = await render(<SharingScreen />);
  expect(mockService.publish).not.toHaveBeenCalled();
  await fireEvent(screen.getByLabelText('Automatic availability updates'), 'valueChange', true);
  expect(mockSetAutomatic).toHaveBeenCalledWith(true);
  expect(screen.getByLabelText('Automatic availability updates').props.value).toBe(true);
});

it('publishes only selected calendars after confirmation and explicitly grants/revokes a matched UID', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  try {
    const screen = await render(<SharingScreen />);
    expect(mockService.publish).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('Work'));
    await fireEvent.press(screen.getByText('Publish / Refresh Availability'));
    expect(mockService.publish).not.toHaveBeenCalled();
    await act(async () => {
      alert.mock.lastCall?.[2]?.find((button) => button.text === 'Publish')?.onPress?.();
    });
    expect(mockService.publish).toHaveBeenCalledWith(['work']);
    expect(screen.getByText('Saved calendars on this phone: 1')).toBeTruthy();
    await fireEvent(screen.getByLabelText('Automatic availability updates'), 'valueChange', true);
    expect(mockSetAutomatic).toHaveBeenCalledWith(true);

    await fireEvent.press(screen.getByLabelText('Share availability with Friend'));
    expect(mockService.share).not.toHaveBeenCalled();
    mockService.grants.mockResolvedValueOnce([{ id: 'owner_friend', ownerId: 'owner', recipientUid: 'friend' }]);
    await act(async () => {
      alert.mock.lastCall?.[2]?.find((button) => button.text === 'Share')?.onPress?.();
    });
    expect(mockService.share).toHaveBeenCalledWith('friend');
    await fireEvent.press(screen.getByLabelText('Revoke sharing friend'));
    expect(mockService.revoke).toHaveBeenCalledWith('friend');
  } finally { alert.mockRestore(); }
});
