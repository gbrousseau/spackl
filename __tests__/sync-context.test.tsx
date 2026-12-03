import React, { useEffect } from 'react';
import { AppState, Text } from 'react-native';
import * as Calendar from 'expo-calendar/legacy';
import { act, render } from '@testing-library/react-native';
import { SyncProvider, useSync } from '@/context/SyncContext';
import { CalendarProvider, useCalendar } from '@/context/CalendarContext';
import { CalendarSyncService } from '@/services/CalendarSyncService';

let mockUser: { uid: string; emailVerified: boolean } | null;
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, identityRevision: 0 }),
}));
jest.mock('@/services/CalendarSyncService', () => ({
  ...jest.requireActual('@/services/CalendarSyncService'),
  CalendarSyncService: jest.fn(),
}));
jest.mock('expo-calendar/legacy', () => ({
  EntityTypes: { EVENT: 'event' },
  getCalendarPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  requestCalendarPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  getCalendarsAsync: jest.fn().mockResolvedValue([{ id: 'local' }]),
  getEventsAsync: jest.fn().mockResolvedValue([]),
}));

const synchronize = jest.fn();
const settings = jest.fn();
let stateChanged: (state: 'active' | 'background') => void;
const removeListener = jest.fn();
function Status() {
  const sync = useSync();
  return <Text>{sync.error ?? `revision:${sync.revision}`}</Text>;
}

function RefreshingCalendar() {
  const { revision } = useSync();
  const { refreshEvents, loading, error } = useCalendar();
  useEffect(() => {
    void refreshEvents(new Date(2026, 11, 2));
  }, [refreshEvents, revision]);
  return <Text>{loading ? 'Loading calendar' : error ?? `calendar:${revision}`}</Text>;
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  AppState.currentState = 'active';
  mockUser = { uid: 'first', emailVerified: true };
  jest.mocked(Calendar.requestCalendarPermissionsAsync).mockReset().mockImplementation(Calendar.getCalendarPermissionsAsync);
  synchronize.mockResolvedValue(undefined);
  settings.mockResolvedValue({ enabled: false, calendarIds: [] });
  (CalendarSyncService as jest.Mock).mockImplementation(() => ({ synchronize, settings }));
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => {
    stateChanged = callback;
    return { remove: removeListener };
  });
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it('syncs after sign-in and foreground return, but not while backgrounded', async () => {
  const screen = await render(<SyncProvider><Status /></SyncProvider>);
  expect(synchronize).toHaveBeenCalledTimes(1);
  await act(async () => {
    AppState.currentState = 'background';
    stateChanged('background');
    await jest.advanceTimersByTimeAsync(600000);
  });
  expect(synchronize).toHaveBeenCalledTimes(1);
  await act(async () => {
    AppState.currentState = 'active';
    stateChanged('active');
  });
  expect(synchronize).toHaveBeenCalledTimes(2);
  await act(async () => { await jest.advanceTimersByTimeAsync(300000); });
  expect(synchronize).toHaveBeenCalledTimes(3);
  await screen.unmount();
  expect(removeListener).toHaveBeenCalledTimes(1);
});

it('does not restart foreground sync through permission activities when refreshing an already authorized calendar', async () => {
  jest.mocked(Calendar.requestCalendarPermissionsAsync).mockImplementationOnce(async () => {
    await Promise.resolve();
    AppState.currentState = 'background';
    stateChanged('background');
    AppState.currentState = 'active';
    stateChanged('active');
    return Calendar.getCalendarPermissionsAsync();
  });
  const screen = await render(
    <CalendarProvider><SyncProvider><RefreshingCalendar /></SyncProvider></CalendarProvider>,
  );
  await act(async () => { await jest.advanceTimersByTimeAsync(10000); });
  expect(Calendar.requestCalendarPermissionsAsync).not.toHaveBeenCalled();
  expect(Calendar.getEventsAsync).toHaveBeenCalledTimes(2);
  expect(synchronize).toHaveBeenCalledTimes(1);
  expect(screen.getByText('calendar:1')).toBeTruthy();
});

it('shows failures, retries with backoff, and clears the error only after a successful pass', async () => {
  synchronize.mockRejectedValueOnce(new Error('offline'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const screen = await render(<SyncProvider><Status /></SyncProvider>);
  expect(screen.getByText('offline')).toBeTruthy();
  await act(async () => { await jest.advanceTimersByTimeAsync(4999); });
  expect(synchronize).toHaveBeenCalledTimes(1);
  await act(async () => { await jest.advanceTimersByTimeAsync(1); });
  expect(synchronize).toHaveBeenCalledTimes(2);
  expect(screen.getByText('revision:1')).toBeTruthy();
  expect(log).toHaveBeenCalledTimes(1);
});

it('backs off repeated failures to one retry per minute rather than starting overlapping work', async () => {
  synchronize.mockRejectedValue(new Error('offline'));
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const screen = await render(<SyncProvider><Status /></SyncProvider>);
  let calls = 1;
  for (const delay of [5000, 10000, 20000, 40000, 60000, 60000]) {
    await act(async () => { await jest.advanceTimersByTimeAsync(delay - 1); });
    expect(synchronize).toHaveBeenCalledTimes(calls);
    await act(async () => { await jest.advanceTimersByTimeAsync(1); });
    expect(synchronize).toHaveBeenCalledTimes(++calls);
  }
  await screen.unmount();
});

it('reports an outstanding network write without duplicating it, then clears the waiting message when it completes', async () => {
  let finish: () => void = () => {};
  synchronize.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
  const screen = await render(<SyncProvider><Status /></SyncProvider>);
  await act(async () => { await jest.advanceTimersByTimeAsync(30000); });
  expect(screen.getByText(/Still waiting for calendar sync/)).toBeTruthy();
  await act(async () => { await jest.advanceTimersByTimeAsync(60000); });
  expect(synchronize).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  expect(screen.getByText('revision:1')).toBeTruthy();
});

it('rejects in-flight account work after logout and prevents stale success from reaching the UI', async () => {
  let finish: () => void = () => {};
  synchronize.mockImplementationOnce((check: () => void) => new Promise<void>((resolve, reject) => {
    finish = () => {
      try { check(); resolve(); } catch (error) { reject(error); }
    };
  }));
  const screen = await render(<SyncProvider><Status /></SyncProvider>);
  mockUser = null;
  await screen.rerender(<SyncProvider><Status /></SyncProvider>);
  await act(async () => finish());
  expect(screen.getByText('revision:0')).toBeTruthy();
  await act(async () => { await jest.advanceTimersByTimeAsync(300000); });
  expect(synchronize).toHaveBeenCalledTimes(1);
});
