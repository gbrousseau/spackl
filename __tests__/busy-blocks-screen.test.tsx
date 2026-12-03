import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import BusyBlocksScreen from '@/app/busy-blocks';
import { AvailabilityService } from '@/services/AvailabilityService';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
  useFocusEffect: (callback: () => (() => void) | undefined) => {
    const React = jest.requireActual('react');
    React.useEffect(callback, [callback]);
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'owner', emailVerified: true } }),
}));
jest.mock('@/context/ThemeContext', () => ({ useTheme: () => ({ isDark: false }) }));
jest.mock('@/components/DateTimePicker', () => ({ DateTimePicker: () => null }));
jest.mock('@/context/SyncContext', () => ({
  useSync: () => ({ savePrivateBlock: mockSave, deletePrivateBlock: mockDelete }),
}));
jest.mock('@/services/AvailabilityService', () => ({
  AvailabilityService: jest.fn(),
  privateBusyBlocksEnabled: () => true,
}));

const mockSave = jest.fn();
const mockDelete = jest.fn();
const schedule = jest.fn();
const service = { privateSchedule: schedule, newPrivateBlockId: () => 'new-block' };

beforeEach(() => {
  jest.clearAllMocks();
  mockSave.mockResolvedValue(undefined);
  mockDelete.mockResolvedValue(undefined);
  schedule.mockResolvedValue({ revision: 0, blocks: [] });
  (AvailabilityService as jest.Mock).mockImplementation(() => service);
});

it('creates a weekly private block and publishes it using the loaded revision', async () => {
  const screen = await render(<BusyBlocksScreen />);
  await fireEvent.press(screen.getByText('Add Busy Block'));
  await fireEvent.changeText(screen.getByLabelText('Private label'), 'Work');
  await fireEvent.press(screen.getByText('[ ] Repeating'));
  await fireEvent.press(screen.getByLabelText('Sat'));
  await fireEvent.press(screen.getByText('Save and Publish'));
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({
    id: 'new-block', label: 'Work', kind: 'weekly',
    weekdays: [1, 2, 3, 4, 5, 6], timeZone: expect.any(String),
  }), 0);
  expect(screen.getByText('Private blocks and shared availability updated.')).toBeTruthy();
});

it('confirms deletion and reports failed publication instead of claiming success', async () => {
  const block = { id: 'block', label: 'Commute', kind: 'once', startMillis: 1000, endMillis: 2000 };
  schedule.mockResolvedValue({ revision: 3, blocks: [block] });
  mockDelete.mockRejectedValueOnce(new Error('Offline: reload before retrying.'));
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const screen = await render(<BusyBlocksScreen />);
    await fireEvent.press(screen.getByLabelText('Delete Commute'));
    expect(mockDelete).not.toHaveBeenCalled();
    await act(async () => alert.mock.lastCall?.[2]?.find((button) => button.text === 'Delete')?.onPress?.());
    expect(mockDelete).toHaveBeenCalledWith('block', 3);
    expect(screen.getByText('Offline: reload before retrying.')).toBeTruthy();
    expect(screen.queryByText('Private blocks and shared availability updated.')).toBeNull();
  } finally {
    alert.mockRestore();
    log.mockRestore();
  }
});

it('preserves the original zone and wall time when editing while the phone is in another zone', async () => {
  schedule.mockResolvedValue({
    revision: 2,
    blocks: [{ id: 'travel', label: 'Travel', kind: 'weekly', timeZone: 'Europe/London',
      startDate: '2026-03-08', endDate: null, weekdays: [7], startMinute: 150, endMinute: 240 }],
  });
  const screen = await render(<BusyBlocksScreen />);
  await fireEvent.press(screen.getByLabelText('Edit Travel'));
  await fireEvent.press(screen.getByText('Save and Publish'));
  expect(mockSave).toHaveBeenCalledWith(expect.objectContaining({
    timeZone: 'Europe/London', startDate: '2026-03-08', startMinute: 150, endMinute: 240,
  }), 2);
});
