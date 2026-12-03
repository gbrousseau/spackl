import { fireEvent, render } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { useNotifications } from '@/context/NotificationContext';
import SettingsScreen from '@/app/(tabs)/settings';

jest.mock('@/context/NotificationContext', () => ({
  useNotifications: jest.fn(),
}));
jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({ isDark: false, toggleTheme: jest.fn() }),
}));
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ signOut: jest.fn() }),
}));
jest.mock('@/components/SharedCalendars', () => ({
  SharedCalendars: () => null,
}));

const retry = jest.fn();
const originalOS = Platform.OS;
let state: ReturnType<typeof useNotifications>;
beforeEach(() => {
  jest.clearAllMocks();
  Platform.OS = 'android';
  state = {
    isEnabled: false,
    available: true,
    loading: false,
    error: null,
    retry,
    toggleNotifications: jest.fn(),
    eventRemindersEnabled: false,
    toggleEventReminders: jest.fn(),
    scheduleEventReminder: jest.fn(),
    cancelEventReminders: jest.fn(),
  };
  jest.mocked(useNotifications).mockReturnValue(state);
});
afterAll(() => {
  Platform.OS = originalOS;
});

it('shows registration errors and an explicit retry instead of a separate saved preference', async () => {
  jest.mocked(useNotifications).mockReturnValue({
    ...state,
    error: 'Notification registration could not be confirmed.',
  });
  const screen = await render(<SettingsScreen />);
  expect(
    screen.getByText('Notification registration could not be confirmed.'),
  ).toBeTruthy();
  await fireEvent.press(screen.getByText('Retry Notification Setup'));
  expect(retry).toHaveBeenCalledTimes(1);
});

it('gates unavailable push, initialization, and disconnected event reminders', async () => {
  jest
    .mocked(useNotifications)
    .mockReturnValue({ ...state, available: false, loading: true });
  const screen = await render(<SettingsScreen />);
  expect(screen.getByLabelText('Push Notifications')).toBeDisabled();
  expect(screen.getByLabelText('Event Reminders')).toBeDisabled();
  expect(screen.getByText('Not available in this beta yet.')).toBeTruthy();
  expect(screen.getByLabelText('Loading notification settings')).toBeTruthy();
});
