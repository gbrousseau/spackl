import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { useRouter } from 'expo-router';
import { PendingInvitationsContext } from '@/context/PendingInvitationsContext';
import { useTheme } from '@/context/ThemeContext';
import DashboardScreen from '../index';

jest.mock('expo-router', () => ({ useRouter: jest.fn() }));
jest.mock('@/context/ThemeContext', () => ({ useTheme: jest.fn() }));

const navigate = jest.fn();
const push = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useRouter).mockReturnValue({
    navigate,
    push,
    back: jest.fn(),
    canGoBack: jest.fn(),
    replace: jest.fn(),
    dismiss: jest.fn(),
    dismissTo: jest.fn(),
    dismissAll: jest.fn(),
    canDismiss: jest.fn(),
    setParams: jest.fn(),
    reload: jest.fn(),
    prefetch: jest.fn(),
  });
  jest
    .mocked(useTheme)
    .mockReturnValue({ isDark: false } as ReturnType<typeof useTheme>);
});

it('opens each dashboard destination, including direct event creation', async () => {
  const screen = await render(<DashboardScreen />);
  await fireEvent.press(screen.getByText('Create Event'));
  expect(push).toHaveBeenCalledWith({
    pathname: '/calendar/event',
    params: { id: '', calendarId: '', selectedDate: '' },
  });
  await fireEvent.press(screen.getByText('View Calendar'));
  expect(navigate).toHaveBeenCalledWith('/(tabs)/calendar');
  await fireEvent.press(screen.getByText('Invitations'));
  expect(navigate).toHaveBeenCalledWith('/(tabs)/invitations');
  await fireEvent.press(screen.getByText('Contacts and Availability'));
  expect(navigate).toHaveBeenCalledWith('/(tabs)/contacts');
  await fireEvent.press(screen.getByText('Calendar Sharing'));
  expect(push).toHaveBeenCalledWith('/sharing');
});

it('shows live invitation count, empty state, and errors without reporting a false zero', async () => {
  const screen = await render(
    <PendingInvitationsContext.Provider value={{ count: 2, failed: false }}>
      <DashboardScreen />
    </PendingInvitationsContext.Provider>,
  );
  expect(screen.getByText('2 invitations awaiting response')).toBeTruthy();
  await screen.rerender(
    <PendingInvitationsContext.Provider value={{ count: 1, failed: false }}>
      <DashboardScreen />
    </PendingInvitationsContext.Provider>,
  );
  expect(screen.getByText('1 invitation awaiting response')).toBeTruthy();
  await screen.rerender(
    <PendingInvitationsContext.Provider value={{ count: 0, failed: false }}>
      <DashboardScreen />
    </PendingInvitationsContext.Provider>,
  );
  expect(screen.getByText('No invitations awaiting response')).toBeTruthy();
  await screen.rerender(
    <PendingInvitationsContext.Provider value={{ failed: true }}>
      <DashboardScreen />
    </PendingInvitationsContext.Provider>,
  );
  expect(screen.getByText('Invitation count unavailable')).toBeTruthy();
  expect(screen.queryByText('No invitations awaiting response')).toBeNull();
});
