import { Platform } from 'react-native';
import * as Calendar from 'expo-calendar/legacy';
import { getDocsFromServer, writeBatch, Timestamp, serverTimestamp } from 'firebase/firestore';
import { AvailabilityService, busyIntervals, dayAvailability } from '@/services/AvailabilityService';

jest.mock('expo-calendar/legacy', () => ({
  EntityTypes: { EVENT: 'event' },
  getCalendarPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  requestCalendarPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  getCalendarsAsync: jest.fn().mockResolvedValue([{ id: 'selected' }, { id: 'private' }]),
  getEventsAsync: jest.fn(),
}));

const start = new Date('2026-12-02T00:00:00Z');
const end = new Date('2026-12-03T00:00:00Z');
const at = (hour: number) => new Date(start.valueOf() + hour * 3600000);
const event = (from: number, to: number) => ({ startDate: at(from), endDate: at(to) });

beforeEach(() => jest.clearAllMocks());

it('merges overlaps and adjacent events, clips the window, and excludes free/canceled events', () => {
  const input = [
    event(12, 14), event(10, 13), event(14, 15), event(-2, 1), event(23, 27),
    { ...event(2, 4), availability: 'free' as Calendar.Availability },
    { ...event(4, 6), status: 'canceled' as Calendar.EventStatus },
  ];
  const blocks = busyIntervals(input, start, end);
  expect(blocks).toEqual([
    { startDate: at(0), endDate: at(1) },
    { startDate: at(10), endDate: at(15) },
    { startDate: at(23), endDate: end },
  ]);
  expect(dayAvailability(blocks, start, end).map((item) => item.busy)).toEqual(
    [true, false, true, false, true],
  );
});

it('blocks the full local day for Android all-day events', () => {
  const original = Platform.OS;
  Platform.OS = 'android';
  try {
    const localStart = new Date(2026, 11, 2);
    const localEnd = new Date(2026, 11, 3);
    expect(busyIntervals([{ ...event(0, 24), allDay: true }], localStart, localEnd))
      .toEqual([{ startDate: localStart, endDate: localEnd }]);
  } finally { Platform.OS = original; }
});

it('does not publish invalid dates as apparently free availability', () => {
  expect(() => busyIntervals([{ startDate: new Date('invalid'), endDate: end }], start, end))
    .toThrow('invalid event dates');
});

it('publishes only sanitized merged intervals from explicitly selected calendars and removes obsolete blocks atomically', async () => {
  const original = Platform.OS;
  Platform.OS = 'android';
  const set = jest.fn();
  const remove = jest.fn();
  const commit = jest.fn().mockResolvedValue(undefined);
  (writeBatch as jest.Mock).mockReturnValue({ set, delete: remove, commit });
  (getDocsFromServer as jest.Mock).mockResolvedValue({
    size: 2,
    docs: [{ id: 'busy-0', ref: { path: 'availability/owner/blocks/busy-0' } }, { id: 'obsolete', ref: { path: 'availability/owner/blocks/obsolete' } }],
  });
  jest.mocked(Calendar.getEventsAsync).mockResolvedValue([
    { ...event(10, 11), title: 'Secret title', notes: 'Secret notes', location: 'Secret location', id: 'native-secret' },
  ] as Calendar.Event[]);
  try {
    await new AvailabilityService('owner').publish(['selected'], start);
    expect(Calendar.getCalendarPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(Calendar.requestCalendarPermissionsAsync).not.toHaveBeenCalled();
    expect(Calendar.getEventsAsync).toHaveBeenCalledWith(['selected'], expect.any(Date), expect.any(Date));
    const blockWrite = set.mock.calls.find(([ref]) => ref.path === 'availability/owner/blocks/busy-0');
    expect(blockWrite?.[1]).toEqual({
      startDate: Timestamp.fromDate(at(10)),
      endDate: Timestamp.fromDate(at(11)),
      publishedAt: serverTimestamp(),
    });
    expect(remove).toHaveBeenCalledWith({ path: 'availability/owner/blocks/obsolete' });
    expect(remove).not.toHaveBeenCalledWith({ path: 'availability/owner/blocks/busy-0' });
    expect(JSON.stringify(set.mock.calls)).not.toMatch(/Secret|native-secret/);
    expect(commit).toHaveBeenCalledTimes(1);
  } finally { Platform.OS = original; }
});

it('requests missing calendar access and reports denial instead of reading or publishing calendars', async () => {
  const original = Platform.OS;
  Platform.OS = 'android';
  (Calendar.getCalendarPermissionsAsync as jest.Mock).mockResolvedValueOnce({ status: 'undetermined' });
  (Calendar.requestCalendarPermissionsAsync as jest.Mock).mockResolvedValueOnce({ status: 'denied' });
  try {
    await expect(new AvailabilityService('owner').publish(['selected'], start))
      .rejects.toThrow('Enable calendar access');
    expect(Calendar.requestCalendarPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(Calendar.getCalendarsAsync).not.toHaveBeenCalled();
    expect(writeBatch).not.toHaveBeenCalled();
  } finally { Platform.OS = original; }
});

it('rejects an empty calendar selection before replacing the previous publication', async () => {
  await expect(new AvailabilityService('owner').publish([])).rejects.toThrow('Select at least one');
  expect(writeBatch).not.toHaveBeenCalled();
});

it.each([
  { count: 223, succeeds: true },
  { count: 224, succeeds: false },
])('enforces the atomic publication bound with $count new intervals', async ({ count, succeeds }) => {
  const original = Platform.OS;
  Platform.OS = 'android';
  const commit = jest.fn().mockResolvedValue(undefined);
  const set = jest.fn();
  const remove = jest.fn();
  (writeBatch as jest.Mock).mockReturnValue({ set, delete: remove, commit });
  (getDocsFromServer as jest.Mock).mockResolvedValue({
    size: 225,
    docs: Array.from({ length: 225 }, (_, index) => ({ id: `old-${index}`, ref: { path: `old-${index}` } })),
  });
  jest.mocked(Calendar.getEventsAsync).mockResolvedValue(
    Array.from({ length: count }, (_, index) => event(index * 2, index * 2 + 0.25)) as Calendar.Event[],
  );
  try {
    const publication = new AvailabilityService('owner').publish(['selected'], start);
    if (succeeds) {
      await publication;
      expect(set.mock.calls.length + remove.mock.calls.length).toBe(450);
      expect(commit).toHaveBeenCalledTimes(1);
    } else {
      await expect(publication).rejects.toThrow('Too many busy intervals');
      expect(writeBatch).not.toHaveBeenCalled();
      expect(commit).not.toHaveBeenCalled();
    }
  } finally { Platform.OS = original; }
});
