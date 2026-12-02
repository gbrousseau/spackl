import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { InvitationService } from '@/services/InvitationService';
import { EventInvitation } from '@/types/calendar';
import InvitationDetailsScreen from '@/app/invitation/[id]';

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
  notes: 'Test Description',
  location: 'Test Location',
  startDate: new Date('2026-01-01T12:00:00Z'),
  endDate: new Date('2026-01-01T13:00:00Z'),
  status: 'pending',
  eventStatus: 'active',
  organizer: { name: 'Host', email: 'host@example.com' },
  createdAt: new Date(),
  updatedAt: new Date(),
  responseUpdatedAt: null,
};

describe('InvitationDetailsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(useLocalSearchParams).mockReturnValue({ id: 'inv-1' });
    jest
      .mocked(useAuth)
      .mockReturnValue({ user: { uid: 'guest' } } as ReturnType<
        typeof useAuth
      >);
    jest
      .mocked(useTheme)
      .mockReturnValue({ isDark: false } as ReturnType<typeof useTheme>);
    jest.mocked(InvitationService).prototype.get.mockResolvedValue(invitation);
    jest
      .mocked(InvitationService)
      .prototype.respond.mockResolvedValue(undefined);
  });

  it('loads the invitation snapshot without needing access to the private event', async () => {
    const screen = await render(<InvitationDetailsScreen />);
    await waitFor(() =>
      expect(screen.getByText('Test Description')).toBeTruthy(),
    );
    expect(screen.getByText('Organized by: Host')).toBeTruthy();
    expect(InvitationService.prototype.get).toHaveBeenCalledWith('inv-1');
  });

  it('responds using the invitation document ID', async () => {
    const screen = await render(<InvitationDetailsScreen />);
    await waitFor(() => expect(screen.getByText('Going')).toBeTruthy());
    await fireEvent.press(screen.getByText('Going'));
    await waitFor(() =>
      expect(InvitationService.prototype.respond).toHaveBeenCalledWith(
        'inv-1',
        'going',
      ),
    );
  });

  it('surfaces calendar projection failures instead of showing success', async () => {
    jest
      .mocked(InvitationService)
      .prototype.respond.mockRejectedValueOnce(
        new Error('Response saved; calendar access denied'),
      );
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    const screen = await render(<InvitationDetailsScreen />);
    await waitFor(() => expect(screen.getByText('Going')).toBeTruthy());
    await fireEvent.press(screen.getByText('Going'));
    await waitFor(() =>
      expect(
        screen.getByText('Response saved; calendar access denied'),
      ).toBeTruthy(),
    );
    log.mockRestore();
  });
});
