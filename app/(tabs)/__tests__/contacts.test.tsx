import React from 'react';
import { Platform } from 'react-native';
import { render, waitFor } from '@testing-library/react-native';
import ContactsScreen from '../contacts';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import * as Contacts from 'expo-contacts';

jest.mock('@/context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: jest.fn(),
}));

jest.mock('@/components/SharedCalendars', () => ({
  SharedCalendars: () => null,
}));

jest.mock('expo-contacts', () => ({
  Fields: {
    Emails: 'emails',
    PhoneNumbers: 'phoneNumbers',
    Image: 'image',
  },
  requestPermissionsAsync: jest.fn(),
  getContactsAsync: jest.fn(),
}));

jest.mock('firebase/firestore', () => ({
  getFirestore: jest.fn(),
  collection: jest.fn(),
  doc: jest.fn(),
  getDoc: jest.fn().mockResolvedValue({ exists: () => false, data: () => ({}) }),
  setDoc: jest.fn(),
  deleteDoc: jest.fn(),
  query: jest.fn(),
  where: jest.fn(),
  getDocs: jest.fn().mockResolvedValue({
    empty: true,
    docs: [],
    forEach: jest.fn(),
  }),
  arrayUnion: jest.fn(),
  updateDoc: jest.fn(),
}));

describe('ContactsScreen', () => {
  const originalOS = Platform.OS;

  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({
      user: { uid: 'u-1' },
      phoneInfo: { phoneNumber: '+15555550123' },
    });
    (useTheme as jest.Mock).mockReturnValue({ isDark: false });
  });

  afterEach(() => {
    (Platform as any).OS = originalOS;
  });

  it('renders web fallback contacts', async () => {
    (Platform as any).OS = 'web';

    const { getByText } = await render(<ContactsScreen />);

    await waitFor(() => {
      expect(getByText('Geoff Brousseau')).toBeTruthy();
      expect(getByText('Alice Johnson')).toBeTruthy();
    });
  });

  it('shows permission error when contact access is denied on native', async () => {
    (Platform as any).OS = 'ios';
    (Contacts.requestPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'denied' });

    const { getByText } = await render(<ContactsScreen />);

    await waitFor(() => {
      expect(getByText('Permission to access contacts was denied')).toBeTruthy();
    });
  });
});
