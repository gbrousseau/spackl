import React from 'react';
import { Alert, Platform } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import EventScreen from '../calendar/event';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { useCalendar } from '@/context/CalendarContext';
import { useEventSync } from '@/hooks/useEventSync';
import { DateTimePicker } from '@/components/DateTimePicker';
import { EventService } from '@/services/EventService';
import * as Calendar from 'expo-calendar/legacy';
import * as Contacts from 'expo-contacts/legacy';

jest.mock('expo-router', () => ({
  useRouter: jest.fn().mockReturnValue({ back: jest.fn() }),
  useLocalSearchParams: jest.fn(),
  useFocusEffect: jest.fn((callback) => {
    const React = jest.requireActual('react');
    React.useEffect(callback, [callback]);
  }),
}));

jest.mock('@/context/ThemeContext', () => ({
  useTheme: jest.fn(),
}));

jest.mock('@/context/CalendarContext', () => ({
  useCalendar: jest.fn(),
}));

jest.mock('@/hooks/useEventSync', () => ({
  useEventSync: jest.fn(),
}));

jest.mock('@/firebaseConfig', () => ({
  FIREBASE_AUTH: { currentUser: { uid: 'user-1' } },
}));

jest.mock('@/components/LocationAutocomplete', () => ({
  LocationAutocomplete: () => null,
}));

jest.mock('@/components/DateTimePicker', () => ({
  DateTimePicker: jest.fn(() => null),
}));

jest.mock('expo-contacts/legacy', () => ({
  Fields: { Emails: 'emails', PhoneNumbers: 'phoneNumbers', Image: 'image' },
  requestPermissionsAsync: jest.fn(),
  getContactsAsync: jest.fn().mockResolvedValue({ data: [] }),
}));

jest.mock('expo-calendar/legacy', () => ({
  EntityTypes: { EVENT: 'event' },
  requestCalendarPermissionsAsync: jest.fn(),
  getCalendarsAsync: jest.fn(),
  getEventAsync: jest.fn(),
  createEventAsync: jest.fn(),
}));

jest.mock('@/services/EventService', () => ({
  ...jest.requireActual('@/services/EventService'),
  EventService: jest.fn().mockImplementation(() => ({
    getEventByLocalId: jest.fn().mockResolvedValue(null),
  })),
}));

describe('EventScreen', () => {
  const originalOS = Platform.OS;
  const saveEvent = jest.fn().mockResolvedValue({ id: 'evt-1' });
  const updateEvent = jest.fn().mockResolvedValue({ id: 'evt-1' });
  const deleteEvent = jest.fn().mockResolvedValue(undefined);
  const refreshEvents = jest.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    jest.clearAllMocks();
    (Contacts.requestPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'granted',
    });
    (useTheme as jest.Mock).mockReturnValue({ isDark: false });
    (useCalendar as jest.Mock).mockReturnValue({ refreshEvents });
    (useEventSync as jest.Mock).mockReturnValue({
      saveEvent,
      updateEvent,
      deleteEvent,
      loading: false,
    });
  });

  afterEach(() => {
    (Platform as any).OS = originalOS;
  });

  it('renders event form in force-new mode', async () => {
    (Platform as any).OS = 'web';
    (useLocalSearchParams as jest.Mock).mockReturnValue({ forceNew: 'true' });

    const { getByText, getByPlaceholderText } = await render(<EventScreen />);

    await waitFor(() => {
      expect(getByText('Event Title')).toBeTruthy();
      expect(getByText('Participants')).toBeTruthy();
      expect(getByPlaceholderText('Enter event title')).toBeTruthy();
      expect(getByText('Create Event')).toBeTruthy();
    });
  });

  it('shows calendar permission error when loading existing event without permission', async () => {
    (Platform as any).OS = 'ios';
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      id: 'evt-1',
      calendarId: 'cal-1',
    });
    (Calendar.requestCalendarPermissionsAsync as jest.Mock).mockResolvedValue({
      status: 'denied',
    });

    const { getByText } = await render(<EventScreen />);

    await waitFor(() => {
      expect(getByText('Calendar permission was denied')).toBeTruthy();
    });
  });

  it('saves a new event from form action', async () => {
    (Platform as any).OS = 'web';
    (useLocalSearchParams as jest.Mock).mockReturnValue({ forceNew: 'true' });

    const { getByText, getByPlaceholderText } = await render(<EventScreen />);

    await waitFor(() => {
      expect(getByPlaceholderText('Enter event title')).toBeTruthy();
    });

    await fireEvent.changeText(
      getByPlaceholderText('Enter event title'),
      'My Test Event',
    );
    await fireEvent.press(getByText('Create Event'));

    await waitFor(() => {
      expect(saveEvent).toHaveBeenCalled();
    });
  });

  it('updates the original event and preserves its fields even with a stale create flag', async () => {
    Platform.OS = 'android';
    (useLocalSearchParams as jest.Mock).mockReturnValue({ forceNew: 'true' });
    jest.mocked(Calendar.requestCalendarPermissionsAsync).mockResolvedValue({
      status: 'granted',
    } as Calendar.PermissionResponse);
    jest.mocked(Calendar.getCalendarsAsync).mockResolvedValue([
      { id: 'cal-1' },
    ] as Calendar.Calendar[]);
    jest.mocked(Calendar.getEventAsync).mockResolvedValue({
      id: 'phone-event',
      calendarId: 'cal-1',
      title: 'Original title',
      location: 'Original location',
      notes: 'Keep these notes',
      startDate: '2026-07-01T10:00:00Z',
      endDate: '2026-07-01T11:00:00Z',
    } as Calendar.Event);

    const screen = await render(<EventScreen />);
    expect(screen.getByText('Create Event')).toBeTruthy();
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      id: 'phone-event',
      calendarId: 'cal-1',
      forceNew: 'true',
    });
    await screen.rerender(<EventScreen />);
    await waitFor(() => {
      expect(screen.getByPlaceholderText('Enter event title')).toHaveProp(
        'value',
        'Original title',
      );
    });
    await fireEvent.changeText(
      screen.getByPlaceholderText('Enter event title'),
      'Edited title',
    );
    await fireEvent.press(screen.getByText('Save Changes'));

    expect(updateEvent).toHaveBeenCalledWith(
      'phone-event',
      expect.objectContaining({
        title: 'Edited title',
        location: 'Original location',
        notes: 'Keep these notes',
        startDate: new Date('2026-07-01T10:00:00Z'),
        endDate: new Date('2026-07-01T11:00:00Z'),
      }),
    );
    expect(saveEvent).not.toHaveBeenCalled();
    expect(screen.getByPlaceholderText('Enter event title')).toHaveProp(
      'value',
      'Edited title',
    );

    jest.mocked(Calendar.getEventAsync).mockResolvedValue({
      id: 'phone-event',
      calendarId: 'cal-1',
      title: 'Updated on phone',
      startDate: '2026-07-01T10:00:00Z',
      endDate: '2026-07-01T11:00:00Z',
    } as Calendar.Event);
    const onFocus = jest.mocked(useFocusEffect).mock.lastCall?.[0];
    expect(onFocus).toBeDefined();
    let cleanup: (() => void) | undefined;
    await act(async () => {
      const result = onFocus?.();
      if (typeof result === 'function') cleanup = result;
    });
    await waitFor(() => {
      expect(screen.getByPlaceholderText('Enter event title')).toHaveProp(
        'value',
        'Updated on phone',
      );
    });
    cleanup?.();

    (useLocalSearchParams as jest.Mock).mockReturnValue({
      id: '',
      calendarId: '',
      selectedDate: '2026-07-02T10:00:00Z',
    });
    await screen.rerender(<EventScreen />);
    expect(screen.getByPlaceholderText('Enter event title')).toHaveProp('value', '');
    await fireEvent.changeText(
      screen.getByPlaceholderText('Enter event title'),
      'A separate new event',
    );
    await fireEvent.press(screen.getByText('Create Event'));
    expect(saveEvent).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'A separate new event', location: '', notes: '' }),
    );
    expect(updateEvent).toHaveBeenCalledTimes(1);
  });

  it('does not overwrite an existing event when its calendar cannot be loaded', async () => {
    Platform.OS = 'android';
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      id: 'phone-event',
      calendarId: 'missing-calendar',
    });
    jest.mocked(Calendar.requestCalendarPermissionsAsync).mockResolvedValue({
      status: 'granted',
    } as Calendar.PermissionResponse);
    jest.mocked(Calendar.getCalendarsAsync).mockResolvedValue([]);

    const screen = await render(<EventScreen />);
    expect(screen.getByText('Calendar not found')).toBeTruthy();
    await fireEvent.press(screen.getByText('Save Changes'));
    expect(updateEvent).not.toHaveBeenCalled();
    expect(saveEvent).not.toHaveBeenCalled();
  });

  it('preserves verified attendee account IDs when an existing invitation event is edited', async () => {
    Platform.OS = 'android';
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'phone-event', calendarId: 'cal-1' });
    jest.mocked(Calendar.requestCalendarPermissionsAsync).mockResolvedValue({ status: 'granted' } as Calendar.PermissionResponse);
    jest.mocked(Calendar.getCalendarsAsync).mockResolvedValue([{ id: 'cal-1' }] as Calendar.Calendar[]);
    jest.mocked(Calendar.getEventAsync).mockResolvedValue({
      id: 'phone-event', calendarId: 'cal-1', title: 'Keep invitees',
      startDate: '2026-07-01T10:00:00Z', endDate: '2026-07-01T11:00:00Z',
    } as Calendar.Event);
    (EventService as jest.Mock).mockImplementationOnce(() => ({
      getEventByLocalId: jest.fn().mockResolvedValue({
        attendees: [{ userId: 'verified-friend', name: 'Friend', email: 'friend@example.com' }],
      }),
    }));
    const screen = await render(<EventScreen />);
    expect(screen.getByText('Friend')).toBeTruthy();
    await fireEvent.press(screen.getByText('Save Changes'));
    expect(updateEvent).toHaveBeenCalledWith('phone-event', expect.objectContaining({
      attendees: [expect.objectContaining({ userId: 'verified-friend' })],
    }));
  });

  it.each([
    { mode: 'date', offset: 24 * 60 * 60 * 1000 },
    { mode: 'time', offset: 60 * 60 * 1000 },
    { mode: 'time', offset: 0 },
  ] as const)(
    'shows invalid $mode input to the user (offset $offset) without a system error',
    async ({ mode, offset }) => {
      Platform.OS = 'android';
      (useLocalSearchParams as jest.Mock).mockReturnValue({ forceNew: 'true' });
      (Calendar.requestCalendarPermissionsAsync as jest.Mock).mockResolvedValue(
        { status: 'granted' },
      );
      const ActualEventService: typeof EventService = jest.requireActual(
        '@/services/EventService',
      ).EventService;
      const service = new ActualEventService('user-1');
      saveEvent.mockImplementationOnce((details) => service.saveEvent(details));
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
      const log = jest.spyOn(console, 'error').mockImplementation(() => {});

      try {
        const screen = await render(<EventScreen />);
        await fireEvent.changeText(
          screen.getByPlaceholderText('Enter event title'),
          'Keep my event',
        );
        const pickers = jest
          .mocked(DateTimePicker)
          .mock.calls.filter(([props]) => props.mode === mode);
        const start = pickers[0][0].value;
        const endPicker = pickers[1][0];
        await act(async () =>
          endPicker.onChange(new Date(start.valueOf() - offset)),
        );
        await fireEvent.press(screen.getByText('Create Event'));

        expect(alert).toHaveBeenCalledWith(
          'Check event details',
          'End date must be after start date',
        );
        expect(screen.getByRole('alert')).toHaveTextContent(
          'End date must be after start date',
        );
        expect(
          screen.getByPlaceholderText('Enter event title').props.value,
        ).toBe('Keep my event');
        expect(log).not.toHaveBeenCalled();
        expect(Calendar.createEventAsync).not.toHaveBeenCalled();
        expect(refreshEvents).not.toHaveBeenCalled();
      } finally {
        alert.mockRestore();
        log.mockRestore();
      }
    },
  );

  it('still logs unexpected save failures and shows their message', async () => {
    Platform.OS = 'web';
    (useLocalSearchParams as jest.Mock).mockReturnValue({ forceNew: 'true' });
    const failure = new Error('Firebase is unavailable');
    saveEvent.mockRejectedValueOnce(failure);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const screen = await render(<EventScreen />);
      await fireEvent.press(screen.getByText('Create Event'));
      expect(screen.getByRole('alert')).toHaveTextContent(failure.message);
      expect(log).toHaveBeenCalledWith('Error saving event:', failure);
      expect(alert).not.toHaveBeenCalled();
    } finally {
      alert.mockRestore();
      log.mockRestore();
    }
  });
});
