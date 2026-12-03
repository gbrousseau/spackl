import React from 'react';
import { render } from '@testing-library/react-native';
import { format } from 'date-fns';
import { useRouter } from 'expo-router';
import { useCalendar } from '@/context/CalendarContext';
import { useSync } from '@/context/SyncContext';
import { useTheme } from '@/context/ThemeContext';
import CalendarScreen from '../calendar/index';

jest.mock('expo-router', () => ({ useRouter: jest.fn() }));
jest.mock('@/context/CalendarContext', () => ({ useCalendar: jest.fn() }));
jest.mock('@/context/SyncContext', () => ({ useSync: jest.fn() }));
jest.mock('@/context/ThemeContext', () => ({ useTheme: jest.fn() }));

it('keeps the calendar view and refreshes it after synchronization', async () => {
  const refreshEvents = jest.fn().mockResolvedValue(undefined);
  jest.mocked(useRouter).mockReturnValue({
    push: jest.fn(),
    navigate: jest.fn(),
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
  jest.mocked(useTheme).mockReturnValue({ isDark: false } as ReturnType<typeof useTheme>);
  jest.mocked(useCalendar).mockReturnValue({
    events: [],
    loading: false,
    error: null,
    refreshEvents,
    clearError: jest.fn(),
  });
  const sync = {
    syncing: false,
    error: null,
    revision: 1,
    settings: { enabled: false, calendarIds: [], confirmed: false },
    lastSynced: null,
    syncNow: jest.fn().mockResolvedValue(true),
    publish: jest.fn().mockResolvedValue(undefined),
    setAutomatic: jest.fn().mockResolvedValue(undefined),
    savePrivateBlock: jest.fn().mockResolvedValue(undefined),
    deletePrivateBlock: jest.fn().mockResolvedValue(undefined),
  };
  jest.mocked(useSync).mockReturnValue(sync);

  const screen = await render(<CalendarScreen />);
  expect(screen.getByText(format(new Date(), 'MMMM yyyy'))).toBeTruthy();
  expect(refreshEvents).toHaveBeenCalledTimes(1);
  jest.mocked(useSync).mockReturnValue({ ...sync, revision: 2 });
  await screen.rerender(<CalendarScreen />);
  expect(refreshEvents).toHaveBeenCalledTimes(2);
});
