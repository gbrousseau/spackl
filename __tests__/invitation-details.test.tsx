import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import { useRoute } from 'expo-router/react-navigation';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { InvitationService } from '@/services/InvitationService';
jest.mock('@/context/SyncContext', () => ({
  useSync: () => ({ revision: 0, syncNow: jest.fn().mockResolvedValue(true) }),
}));
import { EventInvitation } from '@/types/calendar';
import InvitationDetailsScreen from '@/app/invitation/[id]';

jest.mock('@/services/InvitationService');
jest.mock('@/context/AuthContext');
jest.mock('@/context/ThemeContext');
jest.mock('expo-router/react-navigation', () => ({ useRoute: jest.fn() }));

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
    jest.mocked(useRoute).mockReturnValue({
      key: 'invitation',
      name: 'invitation/[id]',
      params: { id: 'inv-1' },
    });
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
        expect.any(Function),
      ),
    );
  });

  it.each([
    'event-1_uid%3Aguest',
    'event-1_email%3Aguest%2540%40example.com',
    'event-1_phone%3A%2B15555550123',
  ])(
    'preserves the document ID through the actual router pipeline: %s',
    async (documentId) => {
      const navigation = jest.requireActual<
        typeof import('expo-router/react-navigation')
      >('expo-router/react-navigation');
      const { LocalRouteParamsContext } = jest.requireActual<
        typeof import('expo-router/build/Route')
      >('expo-router/build/Route');
      const { resolveHref } = jest.requireActual<
        typeof import('expo-router/build/link/href')
      >('expo-router/build/link/href');
      const { getStateFromPath } = jest.requireActual<
        typeof import('expo-router/build/fork/getStateFromPath')
      >('expo-router/build/fork/getStateFromPath');
      const { useLocalSearchParams: actualParams } = jest.requireActual<
        typeof import('expo-router/build/hooks/useLocalSearchParams')
      >('expo-router/build/hooks/useLocalSearchParams');
      const path = resolveHref({
        pathname: '/invitation/[id]',
        params: { id: documentId },
      });
      const parsed = getStateFromPath(path, {
        screens: { 'invitation/[id]': 'invitation/:id' },
      });
      const route = parsed?.routes[0];
      const params = route?.params;
      if (
        !route ||
        !params ||
        !('id' in params) ||
        typeof params.id !== 'string'
      )
        throw new Error('Could not resolve the invitation route.');
      expect(params.id).toBe(documentId);
      jest.mocked(useLocalSearchParams).mockImplementation(actualParams);
      jest.mocked(useRoute).mockImplementation(navigation.useRoute);
      jest
        .mocked(InvitationService)
        .prototype.get.mockImplementation(async (id) =>
          id === documentId ? { ...invitation, id: documentId } : null,
        );
      const screen = await render(
        <navigation.NavigationRouteContext.Provider
          value={{ key: 'invitation', name: route.name, params }}
        >
          <LocalRouteParamsContext.Provider value={params}>
            <InvitationDetailsScreen />
          </LocalRouteParamsContext.Provider>
        </navigation.NavigationRouteContext.Provider>,
      );
      expect(screen.getByText('Test Event')).toBeTruthy();
      expect(InvitationService.prototype.get).toHaveBeenCalledWith(documentId);
      await fireEvent.press(screen.getByText('Going'));
      expect(InvitationService.prototype.respond).toHaveBeenCalledWith(
        documentId,
        'going',
        expect.any(Function),
      );
    },
  );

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
