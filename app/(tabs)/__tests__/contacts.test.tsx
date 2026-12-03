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
jest.mock('expo-router', () => ({
  useRouter: jest.fn(),
  useFocusEffect: (callback: () => (() => void) | undefined) => {
    const React = jest.requireActual('react');
    React.useEffect(callback, [callback]);
  },
}));

describe('ContactsScreen', () => {
  const push = jest.fn();
  const refreshContacts = jest.fn();
  let contactsState: ReturnType<typeof useContacts>;
  beforeEach(() => {
    jest.clearAllMocks();
    (useRouter as jest.Mock).mockReturnValue({ push });
    (useAuth as jest.Mock).mockReturnValue({
      user: { uid: 'user-1', emailVerified: false },
    });
    jest
      .mocked(useTheme)
      .mockReturnValue({ isDark: false } as ReturnType<typeof useTheme>);
    (useGroups as jest.Mock).mockReturnValue({ getContactGroups: () => [] });
    contactsState = {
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
    };
    jest.mocked(useContacts).mockReturnValue(contactsState);
  });

  it('keeps contacts navigable and routes sharing through private availability management', async () => {
    const screen = await render(<ContactsScreen />);
    await fireEvent.press(
      screen.getByLabelText("View Alice Johnson's profile"),
    );
    expect(push).toHaveBeenCalledWith({
      pathname: '/contact/[id]',
      params: { id: 'real-contact' },
    });
    await fireEvent.press(screen.getByText('Manage Calendar Sharing'));
    expect(push).toHaveBeenCalledWith('/sharing');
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
    await fireEvent.press(screen.getByText('Retry'));
    expect(refreshContacts).toHaveBeenCalledTimes(1);
  });

  it('opens group management directly from the contacts list', async () => {
    const screen = await render(<ContactsScreen />);
    await fireEvent.press(screen.getByLabelText('Manage groups'));
    expect(push).toHaveBeenCalledWith('/groups');
  });

  it('shows matched contacts directly after a lookup and keeps all contacts available', async () => {
    const screen = await render(<ContactsScreen />);
    await fireEvent.changeText(
      screen.getByPlaceholderText('Search contacts...'),
      'Alice',
    );
    jest.mocked(useContacts).mockReturnValue({
      ...contactsState,
      matchesChecked: true,
      contacts: [
        ...contactsState.contacts,
        {
          id: 'bob',
          name: 'Bob',
          email: 'bob@example.com',
          userId: 'account-b',
        },
        {
          id: 'carol',
          name: 'Carol',
          email: 'carol@example.com',
          userId: 'account-c',
        },
      ],
    });
    await screen.rerender(<ContactsScreen />);
    expect(screen.getByText('Spackl (2)')).toBeTruthy();
    expect(screen.getByText('Bob')).toBeTruthy();
    expect(screen.getByText('Carol')).toBeTruthy();
    expect(screen.queryByText('Alice Johnson')).toBeNull();
    expect(screen.getByPlaceholderText('Search contacts...').props.value).toBe(
      '',
    );
    await fireEvent.press(screen.getByLabelText("View Bob's profile"));
    expect(push).toHaveBeenCalledWith({
      pathname: '/contact/[id]',
      params: { id: 'bob' },
    });
    await fireEvent.press(screen.getByLabelText('Show all contacts'));
    expect(screen.getByText('Alice Johnson')).toBeTruthy();
    expect(contactsState.matchContacts).not.toHaveBeenCalled();
  });

  it('searches every email field within the selected contact filter', async () => {
    jest.mocked(useContacts).mockReturnValue({
      ...contactsState,
      matchesChecked: true,
      contacts: [
        {
          id: 'bob',
          name: 'Bob',
          email: 'old@example.com',
          emails: ['old@example.com', 'spackl@example.com'],
          userId: 'account-b',
        },
        {
          id: 'carol',
          name: 'Carol',
          email: 'carol@example.com',
          userId: 'account-c',
        },
      ],
    });
    const screen = await render(<ContactsScreen />);
    await fireEvent.changeText(
      screen.getByPlaceholderText('Search contacts...'),
      'spackl@example.com',
    );
    expect(screen.getByText('Bob')).toBeTruthy();
    expect(screen.queryByText('Carol')).toBeNull();
  });

  it('explains zero matches and missing emails without enabling discovery or matching automatically', async () => {
    jest
      .mocked(useContacts)
      .mockReturnValue({ ...contactsState, matchesChecked: true });
    const screen = await render(<ContactsScreen />);
    expect(screen.getByText('No Spackl contacts found.')).toBeTruthy();
    expect(
      screen.getByText('0 of 1 contacts have email addresses.'),
    ).toBeTruthy();
    expect(
      screen.getByText(
        /They must enable Contact Discovery on their own account/,
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('My Discovery Settings'));
    expect(push).toHaveBeenCalledWith('/account');
    await fireEvent.press(screen.getByLabelText('Show all contacts'));
    expect(screen.getByText('Alice Johnson')).toBeTruthy();
    expect(contactsState.matchContacts).not.toHaveBeenCalled();
  });
});
