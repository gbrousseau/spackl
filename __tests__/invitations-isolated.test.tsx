import React from 'react';
import { render } from '@testing-library/react-native';

jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({ isDark: false }),
}));

jest.mock('@/firebaseConfig', () => ({
  FIREBASE_FIRESTORE: {},
}));

jest.mock('firebase/firestore', () => ({
  doc: jest.fn(),
  getDoc: jest.fn(),
  setDoc: jest.fn(),
  updateDoc: jest.fn(),
}));

jest.mock('expo-calendar/legacy', () => ({}));

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual('react');
    useEffect(callback, [callback]);
  },
}));

import InvitationsScreen from '@/app/(tabs)/invitations';

describe('InvitationsScreen isolated', () => {
  it('renders without crashing', () => {
    render(<InvitationsScreen />);
  });
});