import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import InvitationDetailsScreen from '@/app/invitation/[id]';

jest.mock('expo-router');
jest.mock('firebase/firestore', () => ({
  getFirestore: jest.fn(),
  doc: jest.fn(),
  getDoc: jest.fn(),
  updateDoc: jest.fn(),
}));
jest.mock('@/context/AuthContext');
jest.mock('@/context/ThemeContext');

jest.mock('expo-calendar', () => ({
  EntityTypes: { EVENT: 'event' },
  requestCalendarPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  getCalendarsAsync: jest.fn().mockResolvedValue([{ id: 'primary', isPrimary: true }]),
  createEventAsync: jest.fn().mockResolvedValue('event-id'),
}));

describe('InvitationDetailsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();

    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'inv-1' });
    (useRouter as jest.Mock).mockReturnValue({ back: jest.fn() });
    (useAuth as jest.Mock).mockReturnValue({
      user: { phoneNumber: '+1234567890', email: 'test@example.com' },
    });
    (useTheme as jest.Mock).mockReturnValue({ isDark: false });

    (doc as jest.Mock).mockImplementation((...args: unknown[]) => ({
      path: args.slice(1).join('/'),
    }));

    (getDoc as jest.Mock).mockImplementation(async (ref: { path: string }) => {
      if (ref.path === 'invitations/+1234567890') {
        return {
          exists: () => true,
          data: () => ({
            invitations: [
              {
                id: 'inv-1',
                eventId: 'evt-1',
                status: 'pending',
                createdAt: { toDate: () => new Date('2025-01-01T00:00:00Z') },
              },
            ],
          }),
        };
      }

      if (ref.path === 'events/evt-1') {
        return {
          exists: () => true,
          data: () => ({
            title: 'Test Event',
            description: 'Test Description',
            location: 'Test Location',
            startDate: { toDate: () => new Date('2025-01-01T12:00:00Z') },
            endDate: { toDate: () => new Date('2025-01-01T13:00:00Z') },
            organizer: { name: 'Test Organizer', email: 'host@example.com' },
          }),
        };
      }

      return { exists: () => false, data: () => ({}) };
    });

    (updateDoc as jest.Mock).mockResolvedValue(undefined);
  });

  it('renders invitation details screen shell', async () => {
    const { getByText } = await render(<InvitationDetailsScreen />);
    await waitFor(() => {
      expect(getByText('Your Response')).toBeTruthy();
    });
  });

  it('displays invitation details once loaded', async () => {
    const { getByText } = await render(<InvitationDetailsScreen />);

    await waitFor(() => {
      expect(getByText('Test Event')).toBeTruthy();
      expect(getByText('Test Description')).toBeTruthy();
      expect(getByText('Test Location')).toBeTruthy();
      expect(getByText('Organized by: Test Organizer')).toBeTruthy();
    });
  });

  it('updates status when user presses Going', async () => {
    const { getByText } = await render(<InvitationDetailsScreen />);

    await waitFor(() => {
      expect(getByText('Going')).toBeTruthy();
    });

    fireEvent.press(getByText('Going'));

    await waitFor(() => {
      expect(updateDoc).toHaveBeenCalledWith(expect.any(Object), { status: 'going' });
    });
  });

  it('shows error state when invitation loading fails', async () => {
    (getDoc as jest.Mock).mockRejectedValueOnce(new Error('load failed'));

    const { getByText } = await render(<InvitationDetailsScreen />);

    await waitFor(() => {
      expect(getByText('Failed to load invitation details')).toBeTruthy();
    });
  });
});
