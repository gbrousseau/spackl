import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { useRouter } from 'expo-router';
import { doc, getDoc } from 'firebase/firestore';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import InvitationsScreen from '@/app/(tabs)/invitations';

jest.mock('expo-router');
jest.mock('firebase/firestore', () => ({
  getFirestore: jest.fn(),
  doc: jest.fn(),
  getDoc: jest.fn(),
  setDoc: jest.fn(),
  updateDoc: jest.fn(),
}));
jest.mock('@/context/AuthContext');
jest.mock('@/context/ThemeContext');

describe('InvitationsScreen', () => {
  const mockPush = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();

    (useRouter as jest.Mock).mockReturnValue({ push: mockPush });
    (useAuth as jest.Mock).mockReturnValue({
      user: { phoneNumber: '+1234567890', email: 'test@example.com' },
    });
    (useTheme as jest.Mock).mockReturnValue({ isDark: false });

    (doc as jest.Mock).mockImplementation((...args: unknown[]) => ({
      path: args.slice(1).join('/'),
    }));

    (getDoc as jest.Mock).mockImplementation(async (ref: { path: string }) => {
      if (ref.path === 'invitations/1234567890') {
        return {
          exists: () => true,
          data: () => ({
            invitations: [
              {
                eventId: 'inv-1',
                eventTitle: 'Test Event 1',
                startDate: { seconds: 1715600000 },
                endDate: { seconds: 1715603600 },
                location: 'Test Location 1',
                organize: { name: 'Host 1', email: 'host1@example.com' },
                status: 'pending',
                createdAt: { seconds: 1715590000 },
              },
              {
                eventId: 'inv-2',
                eventTitle: 'Test Event 2',
                startDate: { seconds: 1715700000 },
                endDate: { seconds: 1715703600 },
                location: 'Test Location 2',
                organize: { name: 'Host 2', email: 'host2@example.com' },
                status: 'going',
                createdAt: { seconds: 1715690000 },
              },
            ],
          }),
        };
      }

      return {
        exists: () => false,
        data: () => ({}),
      };
    });
  });

  it('renders invitations screen shell', async () => {
    const { getByText } = await render(<InvitationsScreen />);
    expect(getByText('Invitations')).toBeTruthy();
  });

  it('displays invitations once loaded', async () => {
    const { getByText } = await render(<InvitationsScreen />);

    await waitFor(() => {
      expect(getByText('Test Event 1')).toBeTruthy();
      expect(getByText('Test Event 2')).toBeTruthy();
    });
    expect(getDoc).toHaveBeenCalledWith(expect.objectContaining({ path: 'invitations/1234567890' }));
  });

  it('navigates to invitation details on card press', async () => {
    const { getAllByTestId } = await render(<InvitationsScreen />);

    await waitFor(() => {
      expect(getAllByTestId('invitation-card').length).toBeGreaterThan(0);
    });

    fireEvent.press(getAllByTestId('invitation-card')[0]);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/invitation/[id]',
      params: { id: 'inv-1' },
    });
  });

  it('shows error state when loading invitations fails', async () => {
    (getDoc as jest.Mock).mockRejectedValueOnce(new Error('load failed'));

    const { getByText } = await render(<InvitationsScreen />);

    await waitFor(() => {
      expect(getByText('Failed to load invitations')).toBeTruthy();
    });
  });
});
