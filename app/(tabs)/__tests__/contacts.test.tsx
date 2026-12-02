import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { useRouter } from 'expo-router';
import { useContacts } from '@/context/ContactsContext';
import { useGroups } from '@/context/GroupContext';
import { useTheme } from '@/context/ThemeContext';
import { setDoc, getDoc } from 'firebase/firestore';
import ContactsScreen from '../contacts';
import { useAuth } from '@/context/AuthContext';

jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/context/ContactsContext');
jest.mock('@/context/GroupContext');
jest.mock('@/context/ThemeContext');

describe('ContactsScreen', () => {
  const push = jest.fn();
  const refreshContacts = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    (useRouter as jest.Mock).mockReturnValue({ push });
    (useAuth as jest.Mock).mockReturnValue({ user: { uid: 'user-1', emailVerified: false } });
    jest
      .mocked(useTheme)
      .mockReturnValue({ isDark: false } as ReturnType<typeof useTheme>);
    (useGroups as jest.Mock).mockReturnValue({ getContactGroups: () => [] });
    jest.mocked(useContacts).mockReturnValue({
      contacts: [
        {
          id: 'real-contact',
          name: 'Alice Johnson',
          phoneNumbers: [{ number: '+12345678900', label: 'mobile' }],
        },
      ],
      loading: false,
      error: null,
      refreshContacts,
      getContact: jest.fn(),
      clearError: jest.fn(),
      matching: false,
      matchingError: null,
      matchesChecked: false,
      matchContacts: jest.fn(),
    });
  });

  it('keeps contacts navigable but disables all legacy sharing reads and writes', async () => {
    const screen = await render(<ContactsScreen />);
    fireEvent.press(screen.getByLabelText("View Alice Johnson's profile"));
    expect(push).toHaveBeenCalledWith({
      pathname: '/contact/[id]',
      params: { id: 'real-contact' },
    });
    expect(screen.getByText(/Temporarily unavailable/)).toBeTruthy();
    expect(
      screen.queryByLabelText('Share calendar with Alice Johnson'),
    ).toBeNull();
    expect(setDoc).not.toHaveBeenCalled();
    expect(getDoc).not.toHaveBeenCalled();
  });

  it('surfaces provider errors and retries the same native contact loader', async () => {
    jest.mocked(useContacts).mockReturnValue({
      contacts: [],
      loading: false,
      error: 'Contact access is off.',
      refreshContacts,
      getContact: jest.fn(),
      clearError: jest.fn(),
      matching: false,
      matchingError: null,
      matchesChecked: false,
      matchContacts: jest.fn(),
    });
    const screen = await render(<ContactsScreen />);
    expect(screen.getByText('Contact access is off.')).toBeTruthy();
    fireEvent.press(screen.getByText('Retry'));
    expect(refreshContacts).toHaveBeenCalledTimes(1);
  });

  it('opens group management directly from the contacts list', async () => {
    const screen = await render(<ContactsScreen />);
    await fireEvent.press(screen.getByLabelText('Manage groups'));
    expect(push).toHaveBeenCalledWith('/groups');
  });
});
