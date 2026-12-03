import { getDoc, getDocs, runTransaction, Timestamp } from 'firebase/firestore';
import { EventRepository } from '@/services/EventRepository';
import { SavedEvent, serializeEvent } from '@/types/calendar';

const event: SavedEvent = {
  id: 'stable-cloud-id',
  schemaVersion: 2,
  revision: 1,
  ownerId: 'owner',
  title: 'Private meeting',
  startDate: new Date('2026-01-01T10:00:00Z'),
  endDate: new Date('2026-01-01T11:00:00Z'),
  notes: 'Private notes',
  location: 'Private location',
  status: 'active',
  organizer: { name: 'Host', email: 'host@example.com' },
  createdAt: new Date(),
  updatedAt: new Date(),
  attendees: [{ name: 'Guest', email: 'guest@example.com' }],
};

const transaction = { get: jest.fn(), set: jest.fn(), update: jest.fn() };
const snapshot = (exists: boolean, data: object = {}) => ({
  id: event.id,
  exists: () => exists,
  data: () => data,
});

describe('EventRepository', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (runTransaction as jest.Mock).mockImplementation((_db, work) =>
      work(transaction),
    );
  });

  it('creates one private event and one deterministic invitation per recipient, never arrays or local IDs', async () => {
    transaction.get.mockResolvedValue(snapshot(false));
    const repository = new EventRepository('owner');
    await repository.save(
      { ...event, attendees: [...event.attendees!, ...event.attendees!] },
      null,
    );
    expect(transaction.set).toHaveBeenCalledTimes(2);
    expect(transaction.set).toHaveBeenCalledWith(
      expect.objectContaining({ path: `users/owner/events/${event.id}` }),
      expect.objectContaining({
        ownerId: 'owner',
        startDate: Timestamp.fromDate(event.startDate),
        revision: 1,
      }),
    );
    expect(transaction.set).toHaveBeenCalledWith(
      expect.objectContaining({
        path: `invitations/${event.id}_email%3Aguest%40example.com`,
      }),
      expect.objectContaining({
        eventId: event.id,
        recipientEmail: 'guest@example.com',
        recipientUid: null,
        status: 'pending',
        responseUpdatedAt: null,
      }),
    );
    const serialized = transaction.set.mock.calls[0][1];
    expect(serialized).not.toHaveProperty('events');
    expect(serialized).not.toHaveProperty('localCalendarId');
    expect(serialized).not.toHaveProperty('id');
  });

  it('preserves recipient responses during organizer edits and cancels removed recipients', async () => {
    transaction.get
      .mockResolvedValueOnce(snapshot(true, serializeEvent(event)))
      .mockResolvedValue(snapshot(true, { status: 'going' }));
    await new EventRepository('owner').save(
      { ...event, revision: 2, title: 'Changed', attendees: [] },
      event,
    );
    const updates = transaction.update.mock.calls[0][1];
    expect(updates).toEqual({
      eventStatus: 'cancelled',
      updatedAt: expect.any(Timestamp),
    });
  });

  it('rejects stale updates before any write, even if timestamps happen to be equal', async () => {
    transaction.get.mockResolvedValue(
      snapshot(true, serializeEvent({ ...event, revision: 2 })),
    );
    await expect(
      new EventRepository('owner').save({ ...event, revision: 2 }, event),
    ).rejects.toThrow('changed on another device');
    expect(transaction.set).not.toHaveBeenCalled();
    expect(transaction.update).not.toHaveBeenCalled();
  });

  it('keeps delivery document IDs and RSVP fields stable when updating saved recipient snapshots', async () => {
    transaction.get
      .mockResolvedValueOnce(snapshot(true, serializeEvent(event)))
      .mockResolvedValue(snapshot(true, { status: 'going', responseUpdatedAt: Timestamp.fromDate(new Date()) }));
    await new EventRepository('owner').save({ ...event, revision: 2, title: 'New title' }, event);
    expect(transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({ path: `invitations/${event.id}_email%3Aguest%40example.com` }),
      expect.objectContaining({ title: 'New title', eventStatus: 'active' }),
    );
    const update = transaction.update.mock.calls[0][1];
    expect(update).not.toHaveProperty('status');
    expect(update).not.toHaveProperty('responseUpdatedAt');
  });

  it('restores timestamps on direct reads and lists from the same owner path', async () => {
    (getDoc as jest.Mock).mockResolvedValue(
      snapshot(true, serializeEvent(event)),
    );
    (getDocs as jest.Mock).mockResolvedValue({
      docs: [snapshot(true, serializeEvent(event))],
    });
    const repository = new EventRepository('owner');
    expect(await repository.get(event.id)).toEqual(event);
    expect(await repository.list()).toEqual([event]);
    expect(getDocs).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'users/owner/events' }),
    );
  });
});
