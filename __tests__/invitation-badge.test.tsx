import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import TabLayout from '@/app/(tabs)/_layout';
import { useAuth } from '@/context/AuthContext';
import { InvitationService } from '@/services/InvitationService';

jest.mock('expo-router', () => {
  const { Text } =
    jest.requireActual<typeof import('react-native')>('react-native');
  const { usePendingInvitations } = jest.requireActual<
    typeof import('@/context/PendingInvitationsContext')
  >('@/context/PendingInvitationsContext');
  const PendingCount = () => {
    const { count, failed } = usePendingInvitations();
    return (
      <Text testID="dashboard-count">
        {failed ? 'error' : (count ?? 'loading')}
      </Text>
    );
  };
  return {
    Tabs: Object.assign(
      ({ children }: React.PropsWithChildren) => (
        <>
          {children}
          <PendingCount />
        </>
      ),
      {
        Screen: ({
          name,
          options,
        }: {
          name: string;
          options: {
            tabBarBadge?: number | string;
            tabBarAccessibilityLabel?: string;
          };
        }) => (
          <Text
            testID={name}
            accessibilityLabel={options.tabBarAccessibilityLabel}
          >
            {options.tabBarBadge ?? 'no badge'}
          </Text>
        ),
      },
    ),
  };
});
jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({ isDark: false }),
}));
jest.mock('@/services/InvitationService');

let countChanged: (count: number) => void;
let failed: (error: unknown) => void;
const unsubscribe = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useAuth).mockReturnValue({
    user: { uid: 'guest' },
    identityRevision: 0,
  } as ReturnType<typeof useAuth>);
  jest
    .mocked(InvitationService)
    .prototype.subscribePendingCount.mockImplementation((next, error) => {
      countChanged = next;
      failed = error;
      return unsubscribe;
    });
});

it('shows awaiting-response counts on startup and removes the badge when none remain', async () => {
  const screen = await render(<TabLayout />);
  await act(async () => countChanged(2));
  expect(screen.getByTestId('invitations')).toHaveTextContent('2');
  expect(screen.getByTestId('dashboard-count')).toHaveTextContent('2');
  expect(
    screen.getByLabelText('Invitations, 2 awaiting response'),
  ).toBeTruthy();
  await act(async () => countChanged(1));
  expect(screen.getByTestId('invitations')).toHaveTextContent('1');
  await act(async () => countChanged(0));
  expect(screen.getByTestId('invitations')).toHaveTextContent('no badge');
});

it('clears the prior account count and ignores obsolete callbacks on account changes and logout', async () => {
  const screen = await render(<TabLayout />);
  await act(async () => countChanged(3));
  const obsolete = countChanged;
  jest.mocked(useAuth).mockReturnValue({
    user: { uid: 'another' },
    identityRevision: 0,
  } as ReturnType<typeof useAuth>);
  await screen.rerender(<TabLayout />);
  expect(unsubscribe).toHaveBeenCalledTimes(1);
  await act(async () => obsolete(7));
  expect(screen.getByTestId('invitations')).toHaveTextContent('no badge');
  expect(screen.getByTestId('dashboard-count')).toHaveTextContent('loading');
  await act(async () => countChanged(1));
  expect(screen.getByTestId('invitations')).toHaveTextContent('1');
  jest.mocked(useAuth).mockReturnValue({
    user: null,
    identityRevision: 0,
  } as ReturnType<typeof useAuth>);
  await screen.rerender(<TabLayout />);
  expect(unsubscribe).toHaveBeenCalledTimes(2);
  expect(screen.getByTestId('invitations')).toHaveTextContent('no badge');
});

it('shows count failures explicitly and resubscribes on retry and identity refresh', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const screen = await render(<TabLayout />);
  await act(async () => failed(new Error('offline')));
  expect(screen.getByTestId('invitations')).toHaveTextContent('!');
  expect(screen.getByTestId('dashboard-count')).toHaveTextContent('error');
  expect(
    screen.getByText('Unable to check invitations awaiting your response.'),
  ).toBeTruthy();
  await fireEvent.press(screen.getByText('Retry Invitation Count'));
  expect(
    InvitationService.prototype.subscribePendingCount,
  ).toHaveBeenCalledTimes(2);
  await act(async () => countChanged(2));
  expect(screen.queryByText('Retry Invitation Count')).toBeNull();
  expect(screen.getByTestId('invitations')).toHaveTextContent('2');
  const auth = jest.mocked(useAuth).mock.results[0].value;
  jest.mocked(useAuth).mockReturnValue({ ...auth, identityRevision: 1 });
  await screen.rerender(<TabLayout />);
  expect(
    InvitationService.prototype.subscribePendingCount,
  ).toHaveBeenCalledTimes(3);
  log.mockRestore();
});
