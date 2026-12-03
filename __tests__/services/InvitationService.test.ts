import { Platform } from 'react-native';
import * as Calendar from 'expo-calendar/legacy';
import { getDocs, onSnapshot, runTransaction, Timestamp, where } from 'firebase/firestore';
import { InvitationService } from '@/services/InvitationService';
import { LocalEventMappingService } from '@/services/LocalEventMappingService';

jest.mock('expo-calendar/legacy', () => ({
  EntityTypes: { EVENT: 'event' },
  requestCalendarPermissionsAsync: jest
    .fn()
    .mockResolvedValue({ status: 'granted' }),
  getCalendarsAsync: jest
    .fn()
    .mockResolvedValue([
      { id: 'calendar', isPrimary: true, allowsModifications: true },
    ]),
  createEventAsync: jest.fn().mockResolvedValue('native-event'),
  updateEventAsync: jest.fn(),
  deleteEventAsync: jest.fn(),
}));

const now = Timestamp.fromDate(new Date());
const data = {
  schemaVersion: 2,
  eventId: 'cloud-event',
  ownerId: 'owner',
  recipientUid: 'guest',
  recipientEmail: null,
  recipientPhone: null,
  title: 'Invitation',
  startDate: now,
  endDate: now,
  location: '',
  notes: '',
  organizer: { name: 'Host', email: 'host@example.com' },
  eventStatus: 'active',
  status: 'pending',
  createdAt: now,
  updatedAt: now,
  responseUpdatedAt: null,
};
const item = { id: 'invitation-id', exists: () => true, data: () => data };
const transaction = { get: jest.fn(), update: jest.fn() };

describe('InvitationService', () => {
  const originalOS = Platform.OS;
  const getMapping = jest.spyOn(LocalEventMappingService.prototype, 'get');
  const saveMapping = jest.spyOn(LocalEventMappingService.prototype, 'save');
  const findMapping = jest.spyOn(LocalEventMappingService.prototype, 'findByLocalId');
  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'android';
    transaction.get.mockResolvedValue(item);
    (runTransaction as jest.Mock).mockImplementation((_db, work) =>
      work(transaction),
    );
    (getDocs as jest.Mock).mockResolvedValue({ docs: [item] });
    getMapping.mockResolvedValue(null);
    saveMapping.mockResolvedValue(undefined);
    findMapping.mockResolvedValue(null);
  });
  afterEach(() => {
    Platform.OS = originalOS;
  });

  it('does not query an unverified email or infer an identity from device metadata', async () => {
    const service = new InvitationService({
      uid: 'guest',
      email: 'guest@example.com',
      emailVerified: false,
      phoneNumber: null,
    });
    await service.list();
    expect(where).toHaveBeenCalledTimes(1);
    expect(where).toHaveBeenCalledWith('recipientUid', '==', 'guest');
  });

  it('queries verified delivery identities and deduplicates results', async () => {
    const service = new InvitationService({
      uid: 'guest',
      email: 'Guest@example.com',
      emailVerified: true,
      phoneNumber: '+15555550123',
    });
    expect(await service.list()).toHaveLength(1);
    expect(where).toHaveBeenCalledWith(
      'recipientEmail',
      '==',
      'guest@example.com',
    );
    expect(where).toHaveBeenCalledWith('recipientPhone', '==', '+15555550123');
  });

  it('resolves an invited local event only through its mapping and matching recipient invitation', async () => {
    const service = new InvitationService({
      uid: 'guest', email: null, emailVerified: false, phoneNumber: null,
    });
    findMapping.mockResolvedValue({
      eventId: 'cloud-event', eventOwnerId: 'owner', localEventId: 'native-event', localCalendarId: 'calendar',
    });
    (getDocs as jest.Mock).mockResolvedValue({
      docs: [
        { ...item, id: 'wrong-owner', data: () => ({ ...data, ownerId: 'another-owner' }) },
        { ...item, id: 'wrong-event', data: () => ({ ...data, eventId: 'another-event' }) },
        item,
      ],
    });
    expect(await service.getByLocalEventId('native-event')).toEqual(expect.objectContaining({
      id: 'invitation-id', organizer: data.organizer,
    }));
    expect(findMapping).toHaveBeenCalledWith('native-event');
    (getDocs as jest.Mock).mockResolvedValue({ docs: [] });
    await expect(service.getByLocalEventId('native-event')).rejects.toThrow('invitation linked');
  });

  it('does not read invitations for unlinked or organizer-owned native events', async () => {
    const service = new InvitationService({
      uid: 'guest', email: null, emailVerified: false, phoneNumber: null,
    });
    expect(await service.getByLocalEventId('unlinked')).toBeNull();
    findMapping.mockResolvedValue({
      eventId: 'cloud-event', eventOwnerId: 'guest', localEventId: 'native-event', localCalendarId: 'calendar',
    });
    expect(await service.getByLocalEventId('native-event')).toBeNull();
    expect(getDocs).not.toHaveBeenCalled();
  });

  it('counts unique active pending invitations across verified identities and follows responses and cancellations', () => {
    const listeners: ((snapshot: { docs: (typeof item)[] }) => void)[] = [];
    const unsubscribe = jest.fn();
    (onSnapshot as jest.Mock).mockImplementation((_query, next) => {
      listeners.push(next);
      return unsubscribe;
    });
    const service = new InvitationService({
      uid: 'guest', email: 'Guest@example.com', emailVerified: true, phoneNumber: '+15555550123',
    });
    const count = jest.fn();
    const error = jest.fn();
    const stop = service.subscribePendingCount(count, error);
    listeners[0]({ docs: [item] });
    listeners[1]({ docs: [item] });
    expect(count).not.toHaveBeenCalled();
    listeners[2]({ docs: [item, { ...item, id: 'responded', data: () => ({ ...data, status: 'going' }) }] });
    expect(count).toHaveBeenLastCalledWith(1);
    for (const listener of listeners)
      listener({ docs: [{ ...item, data: () => ({ ...data, status: 'going' }) }] });
    expect(count).toHaveBeenLastCalledWith(0);
    for (const listener of listeners)
      listener({ docs: [item, { ...item, id: 'cancelled', data: () => ({ ...data, eventStatus: 'cancelled' }) }] });
    expect(count).toHaveBeenLastCalledWith(1);
    stop();
    expect(unsubscribe).toHaveBeenCalledTimes(3);
    count.mockClear();
    listeners[0]({ docs: [] });
    expect(count).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it('does not watch an unverified email and stops the count on listener or invalid-data failures', () => {
    let receive: (snapshot: { docs: (typeof item)[] }) => void = () => {};
    let fail: (error: Error) => void = () => {};
    const unsubscribe = jest.fn();
    (onSnapshot as jest.Mock).mockImplementation((_query, next, error) => {
      receive = next;
      fail = error;
      return unsubscribe;
    });
    const service = new InvitationService({
      uid: 'guest', email: 'guest@example.com', emailVerified: false, phoneNumber: null,
    });
    const count = jest.fn();
    const error = jest.fn();
    service.subscribePendingCount(count, error);
    expect(where).toHaveBeenCalledTimes(1);
    expect(where).toHaveBeenCalledWith('recipientUid', '==', 'guest');
    fail(new Error('offline'));
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ message: 'offline' }));
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    receive({ docs: [item] });
    expect(count).not.toHaveBeenCalled();
    service.subscribePendingCount(count, error);
    receive({ docs: [{ ...item, data: () => ({ ...data, schemaVersion: 999 }) }] });
    expect(error).toHaveBeenCalledTimes(2);
    expect(unsubscribe).toHaveBeenCalledTimes(2);
    expect(count).not.toHaveBeenCalled();
  });

  it('updates the mapped native event on repeated acceptance rather than creating a duplicate', async () => {
    const service = new InvitationService({
      uid: 'guest',
      email: null,
      emailVerified: false,
      phoneNumber: null,
    });
    await service.respond('invitation-id', 'going');
    expect(saveMapping).toHaveBeenCalledWith({
      eventId: 'cloud-event',
      eventOwnerId: 'owner',
      localEventId: 'native-event',
      localCalendarId: 'calendar',
    });
    getMapping.mockResolvedValue({
      eventId: 'cloud-event',
      eventOwnerId: 'owner',
      localEventId: 'native-event',
      localCalendarId: 'calendar',
    });
    await service.respond('invitation-id', 'going');
    expect(Calendar.createEventAsync).toHaveBeenCalledTimes(1);
    expect(Calendar.updateEventAsync).toHaveBeenCalledWith(
      'native-event',
      expect.objectContaining({ title: 'Invitation' }),
    );
    expect(transaction.update).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'invitations/invitation-id' }),
      {
        status: 'going',
        responseUpdatedAt: expect.any(Timestamp),
      },
    );
  });

  it('surfaces calendar failures after recording the response', async () => {
    jest
      .mocked(Calendar.createEventAsync)
      .mockRejectedValueOnce(new Error('permission revoked'));
    const service = new InvitationService({
      uid: 'guest',
      email: null,
      emailVerified: false,
      phoneNumber: null,
    });
    await expect(service.respond('invitation-id', 'going')).rejects.toThrow(
      'response was saved',
    );
    expect(transaction.update).toHaveBeenCalled();
  });

  it('does not create a native event after the responding account changes', async () => {
    let active = true;
    transaction.update.mockImplementationOnce(() => { active = false; });
    const service = new InvitationService({
      uid: 'guest', email: null, emailVerified: false, phoneNumber: null,
    });
    await expect(service.respond('invitation-id', 'going', () => {
      if (!active) throw new Error('Your account changed');
    })).rejects.toThrow('response was saved');
    expect(Calendar.createEventAsync).not.toHaveBeenCalled();
    expect(Calendar.updateEventAsync).not.toHaveBeenCalled();
  });
});
