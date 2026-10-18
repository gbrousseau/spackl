import React from 'react';
import { Platform } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import ContactsScreen from '../contacts';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import * as Contacts from 'expo-contacts';
import { doc, getDoc, getDocs, setDoc, where } from 'firebase/firestore';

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

  it('opens contact details from the profile icon', async () => {
    (Platform as any).OS = 'web';

    const { getAllByText, getByLabelText, getByText } = await render(<ContactsScreen />);

    await waitFor(() => expect(getByLabelText("View Alice Johnson's profile")).toBeTruthy());
    fireEvent.press(getByLabelText("View Alice Johnson's profile"));

    await waitFor(() => {
      expect(getByText('Contact Info')).toBeTruthy();
      expect(getAllByText('+1 234 567 8900')).toHaveLength(2);
    });
  });

  it('shares only the current user events without querying user profiles', async () => {
    (Platform as any).OS = 'web';

    const { getByLabelText } = await render(<ContactsScreen />);

    await waitFor(() => expect(getByLabelText('Share calendar with Alice Johnson')).toBeTruthy());
    fireEvent.press(getByLabelText('Share calendar with Alice Johnson'));

    await waitFor(() => {
      expect(where).toHaveBeenCalledWith('createdBy', '==', 'u-1');
      expect(where).not.toHaveBeenCalledWith('phoneNumber', '==', expect.any(String));
      expect(setDoc).toHaveBeenCalledWith(
        undefined,
        expect.objectContaining({
          'u-1': expect.objectContaining({ sharedBy: 'u-1' }),
        }),
        { merge: true },
      );
    });
  });

  it('does not use device metadata to read a recipient calendar', async () => {
    (Platform as any).OS = 'web';

    const { getByText } = await render(<ContactsScreen />);

    await waitFor(() => expect(getByText('Geoff Brousseau')).toBeTruthy());
    expect(getDoc).not.toHaveBeenCalled();
    expect(getDocs).not.toHaveBeenCalled();
  });

  it('reads the phone-keyed calendar for a verified Firebase phone', async () => {
    (Platform as any).OS = 'web';
    (useAuth as jest.Mock).mockReturnValue({
      user: { uid: 'u-1', phoneNumber: '+15555550123' },
      phoneInfo: { phoneNumber: 'device-name-not-a-phone' },
    });

    await render(<ContactsScreen />);

    await waitFor(() => expect(doc).toHaveBeenCalledWith(undefined, 'sharedCalendars', '15555550123'));
    expect(getDoc).toHaveBeenCalled();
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
