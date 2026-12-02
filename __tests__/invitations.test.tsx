import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { InvitationService } from '@/services/InvitationService';
import { EventInvitation } from '@/types/calendar';
import InvitationsScreen from '@/app/(tabs)/invitations';

jest.mock('expo-router', () => ({
  useRouter: jest.fn(),
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual('react');
    useEffect(callback, [callback]);
  },
}));
jest.mock('@/services/InvitationService');
jest.mock('@/context/AuthContext');
jest.mock('@/context/ThemeContext');

const invitation: EventInvitation = {
  id: 'inv-1',
  eventId: 'event-1',
  schemaVersion: 2,
  ownerId: 'host',
  recipientUid: 'guest',
  recipientEmail: null,
  recipientPhone: null,
  title: 'Test Event',
  startDate: new Date('2026-01-01T12:00:00Z'),
  endDate: new Date('2026-01-01T13:00:00Z'),
  location: 'Test Location',
  notes: '',
  organizer: { name: 'Host', email: 'host@example.com' },
  eventStatus: 'active',
  status: 'pending',
  createdAt: new Date(),
  updatedAt: new Date(),
  responseUpdatedAt: null,
};

describe('InvitationsScreen', () => {
  const push = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    (useRouter as jest.Mock).mockReturnValue({ push });
    jest
      .mocked(useAuth)
      .mockReturnValue({ user: { uid: 'guest' } } as ReturnType<
        typeof useAuth
      >);
    jest
      .mocked(useTheme)
      .mockReturnValue({ isDark: false } as ReturnType<typeof useTheme>);
    jest
      .mocked(InvitationService)
      .prototype.list.mockResolvedValue([invitation]);
  });

  it('loads individual invitations and opens their stable document IDs', async () => {
    const screen = await render(<InvitationsScreen />);
    await waitFor(() => expect(screen.getByText('Test Event')).toBeTruthy());
    fireEvent.press(screen.getByTestId('invitation-card'));
    expect(push).toHaveBeenCalledWith({
      pathname: '/invitation/[id]',
      params: { id: 'inv-1' },
    });
  });

  it('makes organizer cancellations visible', async () => {
    jest
      .mocked(InvitationService)
      .prototype.list.mockResolvedValue([
        { ...invitation, eventStatus: 'cancelled' },
      ]);
    const screen = await render(<InvitationsScreen />);
    await waitFor(() => expect(screen.getByText('Cancelled')).toBeTruthy());
  });

  it('surfaces load failures and supports retry', async () => {
    jest
      .mocked(InvitationService)
      .prototype.list.mockRejectedValueOnce(new Error('offline'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const screen = await render(<InvitationsScreen />);
    await waitFor(() =>
      expect(screen.getByText('Failed to load invitations')).toBeTruthy(),
    );
    fireEvent.press(screen.getByText('Retry'));
    await waitFor(() => expect(screen.getByText('Test Event')).toBeTruthy());
    log.mockRestore();
  });
});
