import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { Platform } from 'react-native';
import * as Calendar from 'expo-calendar/legacy';
import { useLocalSearchParams } from 'expo-router';
import EventScreen from '@/app/(tabs)/calendar/event';
import { EventService } from '@/services/EventService';
import { InvitationService } from '@/services/InvitationService';
import { EventInvitation, SavedEvent } from '@/types/calendar';
import { Group } from '@/services/GroupService';
import { Contact } from '@/context/ContactsContext';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn() }),
  useLocalSearchParams: jest.fn(),
  useFocusEffect: (callback: () => void) => {
    const { useEffect } = jest.requireActual('react');
    useEffect(callback, [callback]);
  },
}));
jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({ isDark: false }),
}));
jest.mock('@/context/CalendarContext', () => ({
  useCalendar: () => ({
    refreshEvents: jest.fn().mockResolvedValue(undefined),
  }),
}));
jest.mock('@/context/ContactsContext', () => ({
  useContacts: () => ({
    contacts: mockContacts,
    getContact: (id: string) =>
      mockContacts.find((contact) => contact.id === id),
    loading: false,
    error: null,
    refreshContacts: jest.fn(),
  }),
}));
jest.mock('@/context/GroupContext', () => ({
  useGroups: () => ({ groups: mockGroups, loading: false, error: null }),
}));
jest.mock('@/components/LocationAutocomplete', () => ({
  LocationAutocomplete: () => null,
}));
jest.mock('@/components/DateTimePicker', () => ({
  DateTimePicker: () => null,
}));
jest.mock('@/firebaseConfig', () => ({
  FIREBASE_AUTH: { currentUser: { uid: 'guest' } },
}));
jest.mock('@/services/EventService');
jest.mock('@/services/InvitationService');
jest.mock('expo-calendar/legacy', () => ({
  EntityTypes: { EVENT: 'event' },
  Availability: { BUSY: 'busy' },
  EventStatus: { CONFIRMED: 'confirmed' },
  requestCalendarPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ status: 'granted' }),
  getCalendarsAsync: jest.fn().mockResolvedValue([{ id: 'calendar' }]),
  getEventAsync: jest.fn(),
}));
jest.mock('expo-contacts/legacy', () => ({
  Fields: {},
  requestPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  getContactsAsync: jest.fn().mockResolvedValue({ data: [] }),
}));
const mockUpdate = jest.fn().mockResolvedValue({ id: 'event' });
const mockSave = jest.fn().mockResolvedValue({ id: 'new-event' });
let mockGroups: Group[] = [];
let mockContacts: Contact[] = [];
jest.mock('@/hooks/useEventSync', () => ({
  useEventSync: () => ({
    updateEvent: mockUpdate,
    saveEvent: mockSave,
    loading: false,
  }),
}));

const dates = {
  startDate: new Date('2026-12-03T12:00:00Z'),
  endDate: new Date('2026-12-03T13:00:00Z'),
};
const organizer = { name: 'Test Host', email: 'host@example.com' };
const invitation: EventInvitation = {
  ...dates,
  id: 'invitation',
  eventId: 'event',
  schemaVersion: 2,
  ownerId: 'host',
  recipientUid: 'guest',
  recipientEmail: null,
  recipientPhone: null,
  title: 'Test Event',
  location: '',
  notes: '',
  organizer,
  eventStatus: 'active',
  status: 'going',
  createdAt: new Date(),
  updatedAt: new Date(),
  responseUpdatedAt: new Date(),
};

const originalOS = Platform.OS;
beforeEach(() => {
  jest.clearAllMocks();
  mockGroups = [];
  mockContacts = [];
  Platform.OS = 'android';
  jest
    .mocked(useLocalSearchParams)
    .mockReturnValue({ id: 'native-event', calendarId: 'calendar' });
  jest.mocked(Calendar.getEventAsync).mockResolvedValue({
    ...dates,
    id: 'native-event',
    calendarId: 'calendar',
    title: 'Test Event',
    allDay: false,
    location: '',
    timeZone: 'UTC',
    notes: '',
    alarms: [],
    recurrenceRule: null,
    availability: Calendar.Availability.BUSY,
    status: Calendar.EventStatus.CONFIRMED,
  });
  jest.mocked(EventService).prototype.getEventByLocalId.mockResolvedValue(null);
  jest
    .mocked(InvitationService)
    .prototype.getByLocalEventId.mockResolvedValue(invitation);
});
afterEach(() => {
  Platform.OS = originalOS;
});

it('shows the invited event creator as organizer without inventing invitees or a remove button', async () => {
  const screen = await render(<EventScreen />);
  expect(screen.getByText('Test Host')).toBeTruthy();
  expect(screen.getByText('host@example.com')).toBeTruthy();
  expect(screen.getByText('Organizer')).toBeTruthy();
  expect(screen.queryByText('No participants added')).toBeNull();
  expect(InvitationService.prototype.getByLocalEventId).toHaveBeenCalledWith(
    'native-event',
  );
  expect(screen.getAllByText('Organizer')).toHaveLength(1);
});

it('keeps the organizer separate from saved invitees on organizer-owned events', async () => {
  const saved: SavedEvent = {
    ...dates,
    id: 'event',
    schemaVersion: 2,
    revision: 1,
    ownerId: 'guest',
    organizer,
    title: 'Test Event',
    location: '',
    notes: '',
    attendees: [],
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  jest
    .mocked(EventService)
    .prototype.getEventByLocalId.mockResolvedValue(saved);
  const screen = await render(<EventScreen />);
  expect(screen.getByText('Test Host')).toBeTruthy();
  expect(InvitationService.prototype.getByLocalEventId).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Save Changes'));
  expect(mockUpdate).toHaveBeenCalledWith(
    'native-event',
    expect.objectContaining({ attendees: [] }),
  );
});

it('does not retain another event organizer when navigating to a new event', async () => {
  const screen = await render(<EventScreen />);
  expect(screen.getByText('Test Host')).toBeTruthy();
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  await screen.rerender(<EventScreen />);
  expect(screen.queryByText('Test Host')).toBeNull();
  expect(screen.queryByText('Organizer')).toBeNull();
});

it('surfaces invitation lookup failures and prevents saving incomplete participant data', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  jest
    .mocked(InvitationService)
    .prototype.getByLocalEventId.mockRejectedValue(new Error('offline'));
  const screen = await render(<EventScreen />);
  expect(
    screen.getByText(
      'Failed to load invitation details. Reopen this event before saving.',
    ),
  ).toBeTruthy();
  expect(screen.getByText('Save Changes').parent).toBeDisabled();
  log.mockRestore();
});

function group(id: string, name: string, members: Group['members']): Group {
  return {
    id,
    name,
    members,
    schemaVersion: 2,
    description: '',
    ownerId: 'guest',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

it('retains both disjoint groups when additions are batched in the same render, including re-adding the first group', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  mockGroups = [
    group('friends', 'Friends', [
      { id: 'alice', name: 'Alice', email: 'alice@example.com' },
    ]),
    group('work', 'Work', [
      { id: 'bob', name: 'Bob', email: 'bob@example.com' },
    ]),
  ];
  const screen = await render(<EventScreen />);
  await fireEvent.press(screen.getByText('Add'));
  await fireEvent.press(screen.getByText('Groups'));
  // Capture handlers before React commits, matching queued native presses.
  const capturePress = (label: string): (() => void) => {
    const element = screen.getByLabelText(label);
    let fiber: typeof element.unstable_fiber | null = element.unstable_fiber;
    while (fiber) {
      const handler = fiber.memoizedProps?.onPress;
      if (typeof handler === 'function') return () => handler();
      fiber = fiber.return;
    }
    throw new Error(`Missing press handler: ${label}`);
  };
  const addFriends = capturePress('Add group Friends');
  const addWork = capturePress('Add group Work');
  await act(async () => {
    addFriends();
    addWork();
  });
  expect(screen.getByText('Participants (2 invitees)')).toBeTruthy();
  await act(async () => addFriends());
  expect(screen.getByText('Participants (2 invitees)')).toBeTruthy();
  expect(
    screen.getByText(/^0 new recipients added from Friends\. 2 total/),
  ).toBeTruthy();
  await fireEvent.press(
    screen.getByRole('button', { name: 'Review Invitations' }),
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm & Save' }));
  expect(mockSave).toHaveBeenCalledWith(
    expect.objectContaining({
      attendees: [
        { name: 'Alice', email: 'alice@example.com' },
        { name: 'Bob', email: 'bob@example.com' },
      ],
    }),
  );
});

it('combines email-only contacts and overlapping groups, reviews unique recipients, and allows removal before sending', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  mockContacts = [
    {
      id: 'alice',
      name: 'Alice',
      email: 'alice@example.com',
      userId: 'alice-uid',
    },
  ];
  mockGroups = [
    group('friends', 'Friends', [
      { id: 'alice', name: 'Alice', email: 'alice@example.com' },
      { id: 'bob', name: 'Bob', email: 'Bob@example.com' },
    ]),
    group('work', 'Work', [
      { id: 'other-bob', name: 'Bob at work', email: 'bob@EXAMPLE.com' },
      {
        id: 'charlie',
        name: 'Charlie',
        phoneNumbers: [{ number: '+1 (555) 555-0123' }],
      },
    ]),
  ];
  const screen = await render(<EventScreen />);
  await fireEvent.changeText(
    screen.getByPlaceholderText('Enter event title'),
    'Group dinner',
  );
  await fireEvent.press(screen.getByText('Add'));
  await fireEvent.press(screen.getByLabelText('Add contact Alice'));
  await fireEvent.press(screen.getByText('Groups'));
  await fireEvent.press(screen.getByLabelText('Add group Friends'));
  await fireEvent.press(screen.getByLabelText('Add group Work'));
  expect(screen.getByText('Participants (3 invitees)')).toBeTruthy();
  expect(mockSave).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByLabelText('Remove Charlie'));
  await fireEvent.press(
    screen.getByRole('button', { name: 'Review Invitations' }),
  );
  expect(screen.getByText('2 recipients')).toBeTruthy();
  expect(screen.getByText('Spackl account (alice@example.com)')).toBeTruthy();
  expect(mockSave).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm & Save' }));
  expect(mockSave).toHaveBeenCalledTimes(1);
  expect(mockSave).toHaveBeenCalledWith(
    expect.objectContaining({
      title: 'Group dinner',
      attendees: [
        { name: 'Alice', email: 'alice@example.com', userId: 'alice-uid' },
        { name: 'Bob', email: 'bob@example.com' },
      ],
    }),
  );
});

it('freezes group recipients at selection, including while reviewing or after groups are removed', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  mockGroups = [
    group('friends', 'Friends', [
      { id: 'bob', name: 'Bob', email: 'bob@example.com' },
    ]),
  ];
  const screen = await render(<EventScreen />);
  await fireEvent.press(screen.getByText('Add'));
  await fireEvent.press(screen.getByText('Groups'));
  await fireEvent.press(screen.getByLabelText('Add group Friends'));
  mockGroups = [
    group('friends', 'Friends', [
      { id: 'dave', name: 'Dave', email: 'dave@example.com' },
    ]),
  ];
  await screen.rerender(<EventScreen />);
  await fireEvent.press(
    screen.getByRole('button', { name: 'Review Invitations' }),
  );
  mockGroups = [];
  await screen.rerender(<EventScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm & Save' }));
  expect(mockSave).toHaveBeenCalledWith(
    expect.objectContaining({
      attendees: [{ name: 'Bob', email: 'bob@example.com' }],
    }),
  );
});

it('rejects invalid group members without partially adding recipients or hiding the failure', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  mockGroups = [
    group('invalid', 'Incomplete group', [
      { id: 'bob', name: 'Bob', email: 'bob@example.com' },
      { id: 'invalid', name: 'No address' },
    ]),
  ];
  const screen = await render(<EventScreen />);
  await fireEvent.press(screen.getByText('Add'));
  await fireEvent.press(screen.getByText('Groups'));
  await fireEvent.press(screen.getByLabelText('Add group Incomplete group'));
  expect(
    screen.getByText(/Incomplete group:.*No recipients were added/),
  ).toBeTruthy();
  expect(screen.getByText('Participants (0 invitees)')).toBeTruthy();
  expect(mockSave).not.toHaveBeenCalled();
});

it('does not rebind a group snapshot using a recycled native contact ID', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  mockContacts = [
    {
      id: 'recycled',
      name: 'Different contact',
      email: 'different@example.com',
      userId: 'different-uid',
    },
  ];
  mockGroups = [
    group('friends', 'Friends', [
      {
        id: 'recycled',
        name: 'Original contact',
        email: 'original@example.com',
      },
    ]),
  ];
  const screen = await render(<EventScreen />);
  await fireEvent.press(screen.getByText('Add'));
  await fireEvent.press(screen.getByText('Groups'));
  await fireEvent.press(screen.getByLabelText('Add group Friends'));
  await fireEvent.press(
    screen.getByRole('button', { name: 'Review Invitations' }),
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm & Save' }));
  expect(mockSave).toHaveBeenCalledWith(
    expect.objectContaining({
      attendees: [{ name: 'Original contact', email: 'original@example.com' }],
    }),
  );
});

it('reviews cancellation of removed invitees and does not expand changed groups on an existing event', async () => {
  const saved: SavedEvent = {
    ...dates,
    id: 'event',
    schemaVersion: 2,
    revision: 1,
    ownerId: 'guest',
    organizer,
    title: 'Test Event',
    location: '',
    notes: '',
    attendees: [{ name: 'Bob', email: 'bob@example.com' }],
    status: 'active',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  mockGroups = [
    group('friends', 'Friends', [
      { id: 'dave', name: 'Dave', email: 'dave@example.com' },
    ]),
  ];
  jest
    .mocked(EventService)
    .prototype.getEventByLocalId.mockResolvedValue(saved);
  const screen = await render(<EventScreen />);
  expect(screen.getByText('Participants (1 invitee)')).toBeTruthy();
  expect(screen.queryByText('Dave')).toBeNull();
  await fireEvent.press(screen.getByLabelText('Remove Bob'));
  await fireEvent.press(
    screen.getByRole('button', { name: 'Review Invitations' }),
  );
  expect(screen.getByText('1 invitation will be cancelled')).toBeTruthy();
  expect(screen.getByText('0 recipients')).toBeTruthy();
  expect(mockUpdate).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm & Save' }));
  expect(mockUpdate).toHaveBeenCalledWith(
    'native-event',
    expect.objectContaining({ attendees: [] }),
  );
});

it('keeps the reviewed recipients available for an explicit retry after a save failure', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  mockGroups = [
    group('friends', 'Friends', [
      { id: 'bob', name: 'Bob', email: 'bob@example.com' },
    ]),
  ];
  mockSave.mockRejectedValueOnce(new Error('Offline; please retry'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  const screen = await render(<EventScreen />);
  await fireEvent.press(screen.getByText('Add'));
  await fireEvent.press(screen.getByText('Groups'));
  await fireEvent.press(screen.getByLabelText('Add group Friends'));
  await fireEvent.press(
    screen.getByRole('button', { name: 'Review Invitations' }),
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm & Save' }));
  expect(screen.getAllByText('Offline; please retry').length).toBeGreaterThan(
    0,
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm & Save' }));
  expect(mockSave).toHaveBeenCalledTimes(2);
  expect(mockSave.mock.calls[0]).toEqual(mockSave.mock.calls[1]);
  log.mockRestore();
});

it('does not create two events from repeated confirmation while a save is outstanding', async () => {
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  mockGroups = [
    group('friends', 'Friends', [
      { id: 'bob', name: 'Bob', email: 'bob@example.com' },
    ]),
  ];
  let finish: (value: { id: string }) => void = () => {};
  mockSave.mockImplementationOnce(
    () =>
      new Promise<{ id: string }>((resolve) => {
        finish = resolve;
      }),
  );
  const screen = await render(<EventScreen />);
  await fireEvent.press(screen.getByText('Add'));
  await fireEvent.press(screen.getByText('Groups'));
  await fireEvent.press(screen.getByLabelText('Add group Friends'));
  await fireEvent.press(
    screen.getByRole('button', { name: 'Review Invitations' }),
  );
  const confirm = screen.getByRole('button', { name: 'Confirm & Save' });
  await fireEvent.press(confirm);
  await fireEvent.press(confirm);
  expect(mockSave).toHaveBeenCalledTimes(1);
  await act(async () => finish({ id: 'event' }));
});
