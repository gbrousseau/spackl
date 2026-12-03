import * as Calendar from 'expo-calendar/legacy';
import { getDocFromServer, getDocsFromServer, serverTimestamp, Timestamp, writeBatch } from 'firebase/firestore';
import { AvailabilityService } from '@/services/AvailabilityService';
import { PrivateBusyBlock } from '@/lib/privateBusyBlocks';

jest.mock('expo-calendar/legacy', () => ({
  EntityTypes: { EVENT: 'event' },
  getCalendarPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  getCalendarsAsync: jest.fn().mockResolvedValue([{ id: 'chosen' }]),
  getEventsAsync: jest.fn().mockResolvedValue([]),
}));

const now = new Date('2027-03-08T00:00:00Z');
const block: PrivateBusyBlock = {
  id: 'private', label: 'Secret commute', kind: 'once',
  startMillis: Date.parse('2027-03-08T10:00:00Z'),
  endMillis: Date.parse('2027-03-08T11:00:00Z'),
};
const set = jest.fn();
const remove = jest.fn();
const commit = jest.fn();
const snapshots: Record<string, unknown> = {};

beforeEach(() => {
  jest.clearAllMocks();
  process.env.EXPO_PUBLIC_PRIVATE_BUSY_BLOCKS_ENABLED = 'true';
  Object.keys(snapshots).forEach((key) => delete snapshots[key]);
  commit.mockResolvedValue(undefined);
  (writeBatch as jest.Mock).mockReturnValue({ set, delete: remove, commit });
  (getDocFromServer as jest.Mock).mockImplementation(async (ref: { path: string }) => {
    const data = snapshots[ref.path];
    return { exists: () => data !== undefined, data: () => data };
  });
  (getDocsFromServer as jest.Mock).mockResolvedValue({ size: 0, docs: [] });
});

afterEach(() => { delete process.env.EXPO_PUBLIC_PRIVATE_BUSY_BLOCKS_ENABLED; });

it('atomically saves a private block and publishes only anonymous busy times without calendar permission', async () => {
  await new AvailabilityService('owner').savePrivateBlock(block, [], 0, now);
  expect(Calendar.getCalendarPermissionsAsync).not.toHaveBeenCalled();
  expect(Calendar.getEventsAsync).not.toHaveBeenCalled();
  expect(set.mock.calls.find(([ref]) => ref.path === 'users/owner/privateAvailability/schedule')?.[1])
    .toEqual({ revision: 1, blocks: [block] });
  expect(set.mock.calls.find(([ref]) => ref.path === 'availability/owner')?.[1])
    .toEqual(expect.objectContaining({ scheduleRevision: 1, previousPublishedAt: null, publishedAt: serverTimestamp() }));
  expect(set.mock.calls.find(([ref]) => ref.path === 'availability/owner/blocks/busy-0')?.[1])
    .toEqual({ startDate: Timestamp.fromDate(new Date(block.startMillis)), endDate: Timestamp.fromDate(new Date(block.endMillis)), publishedAt: serverTimestamp() });
  expect(JSON.stringify(set.mock.calls.filter(([ref]) => ref.path.startsWith('availability/')))).not.toContain('Secret commute');
  expect(commit).toHaveBeenCalledTimes(1);
});

it('refuses to replace another phone’s unconfirmed calendar selection or a stale edit', async () => {
  snapshots['users/owner/sharing/settings'] = { calendarIds: ['chosen'] };
  await expect(new AvailabilityService('owner').savePrivateBlock(block, [], 0, now))
    .rejects.toThrow('has not confirmed');
  expect(writeBatch).not.toHaveBeenCalled();
  snapshots['users/owner/sharing/settings'] = { calendarIds: [] };
  snapshots['users/owner/privateAvailability/schedule'] = { revision: 2, blocks: [block] };
  await expect(new AvailabilityService('owner').deletePrivateBlock('private', [], 1, now))
    .rejects.toThrow('changed on another device');
  expect(writeBatch).not.toHaveBeenCalled();
});

it('merges calendar events with existing blocks and links publication to the current revision', async () => {
  snapshots['users/owner/privateAvailability/schedule'] = { revision: 1, blocks: [block] };
  const previous = Timestamp.fromDate(new Date('2027-03-07T12:00:00Z'));
  snapshots['availability/owner'] = { publishedAt: previous };
  jest.mocked(Calendar.getEventsAsync).mockResolvedValueOnce([
    { startDate: new Date('2027-03-08T10:30:00Z'), endDate: new Date('2027-03-08T12:00:00Z'), title: 'Private meeting' },
  ] as Calendar.Event[]);
  await new AvailabilityService('owner').publish(['chosen'], now);
  expect(set.mock.calls.find(([ref]) => ref.path === 'availability/owner')?.[1])
    .toEqual(expect.objectContaining({ scheduleRevision: 1, previousPublishedAt: previous }));
  expect(set.mock.calls.find(([ref]) => ref.path === 'availability/owner/blocks/busy-0')?.[1])
    .toEqual({ startDate: Timestamp.fromDate(new Date(block.startMillis)), endDate: Timestamp.fromDate(new Date('2027-03-08T12:00:00Z')), publishedAt: serverTimestamp() });
  expect(JSON.stringify(set.mock.calls)).not.toMatch(/Secret commute|Private meeting/);
});

it('allows a deliberate empty publication and deletes the last private block atomically', async () => {
  const service = new AvailabilityService('owner');
  await service.publish([], now);
  expect(commit).toHaveBeenCalledTimes(1);
  snapshots['users/owner/privateAvailability/schedule'] = { revision: 1, blocks: [block] };
  await service.deletePrivateBlock('private', [], 1, now);
  expect(set.mock.calls.find(([ref, data]) =>
    ref.path === 'users/owner/privateAvailability/schedule' && data.revision === 2)?.[1])
    .toEqual({ revision: 2, blocks: [] });
  expect(commit).toHaveBeenCalledTimes(2);
});

it('reports an uncertain block commit and requires a reload before retry', async () => {
  commit.mockRejectedValueOnce(new Error('connection lost'));
  await expect(new AvailabilityService('owner').savePrivateBlock(block, [], 0, now))
    .rejects.toThrow('Could not confirm whether the block was saved and published. Reload blocks before retrying.');
});

it('retains the original publication precondition if another phone publishes during calendar loading', async () => {
  const original = Timestamp.fromDate(new Date('2027-03-07T12:00:00Z'));
  const newer = Timestamp.fromDate(new Date('2027-03-07T13:00:00Z'));
  snapshots['users/owner/sharing/settings'] = { calendarIds: ['chosen'] };
  snapshots['availability/owner'] = { publishedAt: original };
  jest.mocked(Calendar.getEventsAsync).mockImplementationOnce(async () => {
    snapshots['availability/owner'] = { publishedAt: newer };
    return [];
  });
  await new AvailabilityService('owner').savePrivateBlock(block, ['chosen'], 0, now);
  expect(set.mock.calls.find(([ref]) => ref.path === 'availability/owner')?.[1])
    .toEqual(expect.objectContaining({ previousPublishedAt: original }));
});

it('refuses oversized atomic publications without committing a partial update', async () => {
  (getDocsFromServer as jest.Mock).mockResolvedValueOnce({ size: 448, docs: [] });
  await expect(new AvailabilityService('owner').savePrivateBlock(block, [], 0, now))
    .rejects.toThrow('Too many busy intervals');
  expect(writeBatch).not.toHaveBeenCalled();
  expect(commit).not.toHaveBeenCalled();
});
