import { Platform } from 'react-native';
import * as Calendar from 'expo-calendar/legacy';
import { getDocs, runTransaction, Timestamp, where } from 'firebase/firestore';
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
});
