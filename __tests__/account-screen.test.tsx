import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import AccountScreen from '@/app/account';
import { useAuth } from '@/context/AuthContext';
import { User } from 'firebase/auth';
import { IdentityService } from '@/services/IdentityService';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn() }),
  useFocusEffect: (callback: () => (() => void)) => {
    const React = jest.requireActual('react');
    React.useEffect(callback, [callback]);
  },
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('@/context/ThemeContext', () => ({ useTheme: () => ({ isDark: false }) }));
jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/IdentityService');

const refreshIdentity = jest.fn();
const sendVerificationEmail = jest.fn().mockResolvedValue(undefined);
const current = { uid: 'user', email: 'user@example.com', emailVerified: false };

beforeEach(() => {
  jest.clearAllMocks();
  refreshIdentity.mockResolvedValue(current);
  jest.mocked(useAuth).mockReturnValue({
    user: current as User, refreshIdentity, sendVerificationEmail,
    deviceInfo: { platform: 'android', model: 'Test' },
    initializing: false, loading: false, error: null, identityRevision: 0,
    signIn: jest.fn(), signUp: jest.fn(), signOut: jest.fn(),
    signInWithGoogle: jest.fn(), clearError: jest.fn(),
  });
  jest.mocked(IdentityService.prototype.isDiscoverable).mockResolvedValue(false);
  jest.mocked(IdentityService.prototype.setDiscoverable).mockResolvedValue(undefined);
});

it('sends verification, refreshes the verified identity, and only publishes discovery after opt-in', async () => {
  const screen = await render(<AccountScreen />);
  expect(IdentityService.prototype.setDiscoverable).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Send Verification Email'));
  expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
  expect(screen.getByText(/Verification email sent/)).toBeTruthy();

  refreshIdentity.mockResolvedValue({ ...current, emailVerified: true });
  await fireEvent.press(screen.getByText('Check Verification'));
  expect(screen.getByText('Email verified')).toBeTruthy();
  expect(screen.getByText('Contact discovery is off.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Enable Contact Discovery'));
  expect(IdentityService.prototype.setDiscoverable).toHaveBeenCalledWith(true);
  expect(screen.getByText('Contact discovery is on.')).toBeTruthy();
  await fireEvent.press(screen.getByText('Turn Off Discovery'));
  expect(IdentityService.prototype.setDiscoverable).toHaveBeenCalledWith(false);
});

it('surfaces verification failure and allows retry without claiming success', async () => {
  sendVerificationEmail.mockRejectedValueOnce(new Error('Email could not be sent'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const screen = await render(<AccountScreen />);
    await fireEvent.press(screen.getByText('Send Verification Email'));
    expect(screen.getByText('Email could not be sent')).toBeTruthy();
    expect(screen.queryByText(/Verification email sent/)).toBeNull();
    await fireEvent.press(screen.getByText('Send Verification Email'));
    expect(screen.getByText(/Verification email sent/)).toBeTruthy();
  } finally {
    log.mockRestore();
  }
});
