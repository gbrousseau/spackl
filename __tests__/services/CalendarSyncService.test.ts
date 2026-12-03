import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as Calendar from 'expo-calendar/legacy';
import { CalendarSyncService, SyncCancelledError } from '@/services/CalendarSyncService';
import { LocalEventMappingService, runCalendarWork } from '@/services/LocalEventMappingService';
import { AvailabilityService } from '@/services/AvailabilityService';
import { InvitationService } from '@/services/InvitationService';
import { EventRepository } from '@/services/EventRepository';
import { EventInvitation } from '@/types/calendar';

jest.mock('expo-calendar/legacy', () => ({
  getCalendarPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  getEventAsync: jest.fn().mockResolvedValue({ id: 'native' }),
  updateEventAsync: jest.fn().mockResolvedValue(undefined),
  deleteEventAsync: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/services/AvailabilityService');
jest.mock('@/services/InvitationService');
jest.mock('@/services/EventRepository');

const user = { uid: 'guest', email: 'guest@example.com', emailVerified: true, phoneNumber: null };
const mapping = { eventId: 'event', eventOwnerId: 'owner', localEventId: 'native', localCalendarId: 'calendar' };
const now = new Date();
const invitation: EventInvitation = {
  id: 'invite', schemaVersion: 2, eventId: 'event', ownerId: 'owner',
  recipientUid: 'guest', recipientEmail: null, recipientPhone: null,
  title: 'Updated invitation', startDate: now, endDate: new Date(now.valueOf() + 3600000),
  location: 'New location', notes: 'New notes', organizer: { name: 'Host', email: '' },
  eventStatus: 'active', status: 'going', createdAt: now, updatedAt: now, responseUpdatedAt: now,
};
const list = jest.fn();
const publish = jest.fn();
const getFromServer = jest.fn();
const listMappings = jest.spyOn(LocalEventMappingService.prototype, 'listFromServer');
const versions = jest.spyOn(LocalEventMappingService.prototype, 'appliedVersion');
const mark = jest.spyOn(LocalEventMappingService.prototype, 'markApplied');
const remove = jest.spyOn(LocalEventMappingService.prototype, 'remove');
const storage = new Map<string, string>();

beforeEach(() => {
  jest.clearAllMocks();
  storage.clear();
  Platform.OS = 'android';
  jest.mocked(AsyncStorage.getItem).mockImplementation(async (key) => storage.get(key) ?? null);
  jest.mocked(AsyncStorage.setItem).mockImplementation(async (key, value) => { storage.set(key, value); });
  jest.mocked(AsyncStorage.removeItem).mockImplementation(async (key) => { storage.delete(key); });
  listMappings.mockResolvedValue([mapping]);
  versions.mockResolvedValue(null);
  mark.mockResolvedValue(undefined);
  remove.mockResolvedValue(undefined);
  list.mockResolvedValue([invitation]);
  publish.mockResolvedValue(undefined);
  (InvitationService as jest.Mock).mockImplementation(() => ({ list }));
  (AvailabilityService as jest.Mock).mockImplementation(() => ({ publish }));
  (EventRepository as jest.Mock).mockImplementation(() => ({ getFromServer }));
});

it('updates an already accepted invitation from fresh Firebase data, without publishing or creating events', async () => {
  await new CalendarSyncService(user).synchronize(() => {});
  expect(list).toHaveBeenCalledWith(true);
  expect(Calendar.updateEventAsync).toHaveBeenCalledWith('native', {
    title: invitation.title, startDate: invitation.startDate, endDate: invitation.endDate,
    location: invitation.location, notes: invitation.notes,
  });
  expect(publish).not.toHaveBeenCalled();
  expect(storage.has('spackl_sync_guest_pending')).toBe(false);
});

it('does not implicitly accept a pending invitation or repeatedly overwrite an unchanged mapped event', async () => {
  list.mockResolvedValueOnce([{ ...invitation, status: 'pending' }]);
  const service = new CalendarSyncService(user);
  await service.synchronize(() => {});
  expect(Calendar.updateEventAsync).not.toHaveBeenCalled();
  await service.synchronize(() => {});
  versions.mockResolvedValue(mark.mock.calls[0][1]);
  await service.synchronize(() => {});
  expect(Calendar.updateEventAsync).toHaveBeenCalledTimes(1);
});

it('removes the previously accepted cancellation even when a newer pending invitation uses another delivery identity', async () => {
  list.mockResolvedValue([
    { ...invitation, id: 'new-identity', status: 'pending' },
    { ...invitation, eventStatus: 'cancelled' },
  ]);
  await new CalendarSyncService(user).synchronize(() => {});
  expect(Calendar.deleteEventAsync).toHaveBeenCalledWith('native');
  expect(Calendar.updateEventAsync).not.toHaveBeenCalled();
});

it('repairs changed owner events without rewriting a cloud revision already applied on this phone', async () => {
  listMappings.mockResolvedValue([{ ...mapping, eventOwnerId: 'guest' }]);
  getFromServer.mockResolvedValue({ ...invitation, id: 'event', ownerId: 'guest', status: 'active', revision: 2 });
  await new CalendarSyncService(user).synchronize(() => {});
  expect(getFromServer).toHaveBeenCalledWith('event');
  expect(mark).toHaveBeenCalledWith('event', 'owner:2');
  versions.mockResolvedValue('owner:2');
  await new CalendarSyncService(user).synchronize(() => {});
  expect(Calendar.updateEventAsync).toHaveBeenCalledTimes(1);
});

it('does not publish an empty free schedule when calendar permission is lost', async () => {
  const service = new CalendarSyncService(user);
  await service.rememberPublication(['chosen']);
  await service.setEnabled(true);
  jest.mocked(Calendar.getCalendarPermissionsAsync).mockResolvedValueOnce({ status: 'denied' } as Calendar.PermissionResponse);
  await expect(service.synchronize(() => {})).rejects.toThrow('Calendar sync needs calendar access');
  expect(Calendar.updateEventAsync).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
  expect(storage.get('spackl_sync_guest_pending')).toBe('true');
});

it('applies cancellations and safely completes deletion after an earlier pass already removed the native event', async () => {
  list.mockResolvedValue([{ ...invitation, eventStatus: 'cancelled' }]);
  await new CalendarSyncService(user).synchronize(() => {});
  expect(Calendar.deleteEventAsync).toHaveBeenCalledWith('native');
  expect(remove).toHaveBeenCalledWith('event');
  jest.mocked(Calendar.getEventAsync).mockRejectedValueOnce(Object.assign(new Error('not found'), { code: 'E_EVENT_NOT_FOUND' }));
  await new CalendarSyncService(user).synchronize(() => {});
  expect(Calendar.deleteEventAsync).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledTimes(2);
});

it('retains pending work on failure and reconciles it after a service restart', async () => {
  jest.mocked(Calendar.updateEventAsync).mockRejectedValueOnce(new Error('calendar unavailable'));
  await expect(new CalendarSyncService(user).synchronize(() => {})).rejects.toThrow('calendar unavailable');
  expect(storage.get('spackl_sync_guest_pending')).toBe('true');
  await new CalendarSyncService(user).synchronize(() => {});
  expect(storage.has('spackl_sync_guest_pending')).toBe(false);
  expect(Calendar.updateEventAsync).toHaveBeenCalledTimes(2);
});

it('publishes only the locally confirmed selection after explicit opt-in, independent of another account', async () => {
  listMappings.mockResolvedValue([]);
  const service = new CalendarSyncService(user);
  await expect(service.setEnabled(true)).rejects.toThrow('Publish / Refresh Availability');
  await service.rememberPublication(['chosen']);
  await service.synchronize(() => {});
  expect(publish).not.toHaveBeenCalled();
  await service.setEnabled(true);
  await service.synchronize(() => {});
  expect(publish).toHaveBeenCalledWith(['chosen'], expect.any(Date), expect.any(Function));
  expect(await new CalendarSyncService({ ...user, uid: 'other' }).settings()).toEqual({ enabled: false, calendarIds: [], confirmed: false });
  await service.setEnabled(false);
  await service.synchronize(() => {});
  expect(publish).toHaveBeenCalledTimes(1);
});

it('allows explicit automatic publication of blocks without requesting calendar permission', async () => {
  listMappings.mockResolvedValue([]);
  const service = new CalendarSyncService(user);
  await service.rememberPublication([]);
  await service.setEnabled(true);
  await service.synchronize(() => {});
  expect(Calendar.getCalendarPermissionsAsync).not.toHaveBeenCalled();
  expect(publish).toHaveBeenCalledWith([], expect.any(Date), expect.any(Function));
});

it('does not delete mappings or publish when the source cannot be verified or the account changes', async () => {
  list.mockRejectedValueOnce(new Error('offline'));
  await expect(new CalendarSyncService(user).synchronize(() => {})).rejects.toThrow('offline');
  expect(Calendar.deleteEventAsync).not.toHaveBeenCalled();
  const check = jest.fn().mockImplementation(() => {
    if (check.mock.calls.length >= 3) throw new SyncCancelledError();
  });
  await expect(new CalendarSyncService(user).synchronize(check)).rejects.toBeInstanceOf(SyncCancelledError);
  expect(Calendar.updateEventAsync).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});

it('serializes a foreground pass with manual mutations and does not poison the queue after an error', async () => {
  const order: string[] = [];
  const first = runCalendarWork(async () => { order.push('first'); throw new Error('failed'); });
  const second = runCalendarWork(async () => { order.push('second'); });
  await expect(first).rejects.toThrow('failed');
  await second;
  expect(order).toEqual(['first', 'second']);
});
