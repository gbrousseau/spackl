import React from 'react';
import { Platform } from 'react-native';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import EventScreen from '../calendar/event';
import { useLocalSearchParams } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { useCalendar } from '@/context/CalendarContext';
import { useEventSync } from '@/hooks/useEventSync';
import * as Calendar from 'expo-calendar/legacy';

jest.mock('expo-router', () => ({
  useRouter: jest.fn(() => ({ back: jest.fn() })),
  useLocalSearchParams: jest.fn(),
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

jest.mock('@/components/LocationAutocomplete', () => ({
  LocationAutocomplete: () => null,
}));

jest.mock('@/components/DateTimePicker', () => ({
  DateTimePicker: () => null,
}));

jest.mock('expo-contacts', () => ({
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
  EventService: jest.fn().mockImplementation(() => ({
    getEvent: jest.fn().mockResolvedValue(null),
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
    (Calendar.requestCalendarPermissionsAsync as jest.Mock).mockResolvedValue({ status: 'denied' });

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

    fireEvent.changeText(getByPlaceholderText('Enter event title'), 'My Test Event');
    fireEvent.press(getByText('Create Event'));

    await waitFor(() => {
      expect(saveEvent).toHaveBeenCalled();
    });
  });
});
