import { Platform } from 'react-native';
import * as Calendar from 'expo-calendar/legacy';
import { EventService, ValidationError } from '@/services/EventService';
import { EventRepository } from '@/services/EventRepository';
import { LocalEventMappingService } from '@/services/LocalEventMappingService';
import { EventDetails, SavedEvent } from '@/types/calendar';

jest.mock('expo-calendar/legacy', () => ({
  Availability: { BUSY: 'busy' },
  EntityTypes: { EVENT: 'event' },
  requestCalendarPermissionsAsync: jest.fn(),
  getCalendarsAsync: jest.fn(),
  createEventAsync: jest.fn(),
  updateEventAsync: jest.fn(),
  deleteEventAsync: jest.fn(),
  getEventAsync: jest.fn(),
}));

const details: EventDetails = {
  title: 'Team sync',
  startDate: new Date('2026-01-01T10:00:00Z'),
  endDate: new Date('2026-01-01T11:00:00Z'),
};
const saved: SavedEvent = {
  ...details,
  id: 'cloud-event',
  schemaVersion: 2,
  revision: 1,
  ownerId: 'owner',
  organizer: { name: 'Host', email: 'host@example.com' },
  status: 'active',
  createdAt: new Date(),
  updatedAt: new Date(),
  attendees: [],
};
const mapping = {
  eventId: saved.id,
  eventOwnerId: 'owner',
  localEventId: 'phone-event',
  localCalendarId: 'calendar',
};
const repository = {
  newId: jest.spyOn(EventRepository.prototype, 'newId'),
  get: jest.spyOn(EventRepository.prototype, 'get'),
  save: jest.spyOn(EventRepository.prototype, 'save'),
};
const mappings = {
  findByLocalId: jest.spyOn(
    LocalEventMappingService.prototype,
    'findByLocalId',
  ),
  get: jest.spyOn(LocalEventMappingService.prototype, 'get'),
  remove: jest.spyOn(LocalEventMappingService.prototype, 'remove'),
};

describe('EventService canonical storage', () => {
  const originalOS = Platform.OS;
  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'android';
    repository.newId.mockReturnValue(saved.id);
    repository.get.mockResolvedValue(saved);
    repository.save.mockResolvedValue(undefined);
    mappings.get.mockResolvedValue(mapping);
    mappings.findByLocalId.mockResolvedValue(mapping);
    mappings.remove.mockResolvedValue(undefined);
    jest
      .mocked(Calendar.requestCalendarPermissionsAsync)
      .mockResolvedValue({ status: 'granted' } as Calendar.PermissionResponse);
    jest
      .mocked(Calendar.getCalendarsAsync)
      .mockResolvedValue([
        { id: 'calendar', isPrimary: false, allowsModifications: true },
      ] as Calendar.Calendar[]);
    jest.mocked(Calendar.createEventAsync).mockResolvedValue('phone-event');
    jest.mocked(Calendar.updateEventAsync).mockResolvedValue('phone-event');
  });
  afterEach(() => {
    Platform.OS = originalOS;
  });

  it('rejects invalid dates and missing titles before native or cloud writes', async () => {
    const service = new EventService('owner');
    await expect(service.saveEvent({ ...details, title: ' ' })).rejects.toThrow(
      ValidationError,
    );
    await expect(
      service.saveEvent({ ...details, startDate: new Date('invalid') }),
    ).rejects.toThrow('Valid start date');
    await expect(
      service.saveEvent({ ...details, endDate: details.startDate }),
    ).rejects.toThrow('after start date');
    expect(Calendar.createEventAsync).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
  });

  it('saves independent cloud and native IDs atomically with a device mapping', async () => {
    const event = await new EventService('owner').saveEvent(details);
    expect(event.id).toBe('cloud-event');
    expect(event).not.toHaveProperty('localCalendarId');
    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'cloud-event',
        ownerId: 'owner',
        revision: 1,
        status: 'active',
      }),
      null,
      mapping,
    );
    expect(Calendar.createEventAsync).toHaveBeenCalledWith(
      'calendar',
      expect.objectContaining({ title: details.title }),
    );
  });

  it('rejects ambiguous phone-only invitations without guessing a country', async () => {
    await expect(
      new EventService('owner').saveEvent({
        ...details,
        attendees: [{ phoneNumber: '(555) 555-0123' }],
      }),
    ).rejects.toThrow('+country code');
    expect(Calendar.createEventAsync).not.toHaveBeenCalled();
  });

  it('rejects more than the atomic recipient limit before creating a phone event', async () => {
    const attendees = Array.from({ length: 101 }, (_, index) => ({
      email: `guest${index}@example.com`,
    }));
    await expect(
      new EventService('owner').saveEvent({ ...details, attendees }),
    ).rejects.toThrow('up to 100');
    expect(Calendar.createEventAsync).not.toHaveBeenCalled();
  });

  it('stores a deduplicated attendee snapshot and counts the limit by unique delivery identity', async () => {
    const attendees = Array.from({ length: 101 }, () => ({ name: 'Guest', email: ' Guest@Example.com ' }));
    await new EventService('owner').saveEvent({ ...details, attendees });
    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({ attendees: [{ name: 'Guest', email: 'guest@example.com' }] }),
      null, mapping,
    );
    expect(attendees[0].email).toBe(' Guest@Example.com ');
  });

  it('rolls back a newly created phone event when the atomic cloud save fails', async () => {
    repository.save.mockRejectedValueOnce(new Error('offline'));
    await expect(new EventService('owner').saveEvent(details)).rejects.toThrow(
      'offline',
    );
    expect(Calendar.deleteEventAsync).toHaveBeenCalledWith('phone-event');
  });

  it('does not apply the previous account native update when the session changes after the cloud commit', async () => {
    let active = true;
    repository.save.mockImplementationOnce(async () => { active = false; });
    const service = new EventService('owner', undefined, () => {
      if (!active) throw new Error('Your account changed');
    });
    await expect(service.updateEvent(saved.id, { title: 'Updated' })).rejects.toThrow('phone calendar could not be updated');
    expect(repository.save).toHaveBeenCalled();
    expect(Calendar.updateEventAsync).not.toHaveBeenCalled();
  });

  it('resolves a phone event through its mapping before updating the canonical event', async () => {
    await new EventService('owner').updateEventByLocalId('phone-event', {
      title: 'Changed',
    });
    expect(repository.get).toHaveBeenCalledWith('cloud-event');
    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'cloud-event',
        revision: 2,
        title: 'Changed',
      }),
      saved,
    );
    expect(Calendar.updateEventAsync).toHaveBeenCalledWith(
      'phone-event',
      expect.objectContaining({ title: 'Changed' }),
    );
    expect(Calendar.createEventAsync).not.toHaveBeenCalled();
  });

  it('retains a cancellation tombstone rather than deleting the cloud identity', async () => {
    await new EventService('owner').deleteEventByLocalId('phone-event');
    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        id: saved.id,
        status: 'cancelled',
        revision: 2,
      }),
      saved,
    );
    expect(Calendar.deleteEventAsync).toHaveBeenCalledWith('phone-event');
    expect(mappings.remove).toHaveBeenCalledWith(saved.id);
  });

  it('does not edit the organizer event when a native ID maps to an invitation', async () => {
    mappings.findByLocalId.mockResolvedValueOnce({
      ...mapping,
      eventOwnerId: 'someone-else',
    });
    await expect(
      new EventService('owner').updateEventByLocalId('phone-event', details),
    ).rejects.toThrow('Only the organizer');
    expect(repository.save).not.toHaveBeenCalled();
  });
});
