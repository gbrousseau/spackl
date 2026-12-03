import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Calendar from 'expo-calendar/legacy';
import { Platform } from 'react-native';
import { User } from 'firebase/auth';
import { AvailabilityService } from './AvailabilityService';
import { EventRepository } from './EventRepository';
import { InvitationService } from './InvitationService';
import { LocalEventMappingService } from './LocalEventMappingService';

export class SyncCancelledError extends Error {}

export interface SyncSettings {
  enabled: boolean;
  calendarIds: string[];
  confirmed: boolean;
}

export class CalendarSyncService {
  constructor(private readonly user: Pick<User, 'uid' | 'email' | 'emailVerified' | 'phoneNumber'>) {}

  private key(name: string) {
    return `spackl_sync_${encodeURIComponent(this.user.uid)}_${name}`;
  }

  async settings(): Promise<SyncSettings> {
    const stored = await AsyncStorage.getItem(this.key('settings'));
    if (!stored) return { enabled: false, calendarIds: [], confirmed: false };
    const data: unknown = JSON.parse(stored);
    if (!data || typeof data !== 'object' || !('enabled' in data) ||
        typeof data.enabled !== 'boolean' || !('calendarIds' in data) ||
        !Array.isArray(data.calendarIds) ||
        !data.calendarIds.every((id: unknown) => typeof id === 'string') ||
        ('confirmed' in data && typeof data.confirmed !== 'boolean'))
      throw new Error('Invalid automatic-sync settings. Publish your selection again.');
    return {
      enabled: data.enabled,
      calendarIds: data.calendarIds,
      confirmed: 'confirmed' in data && typeof data.confirmed === 'boolean'
        ? data.confirmed : data.calendarIds.length > 0,
    };
  }

  async rememberPublication(calendarIds: string[]): Promise<void> {
    const settings = await this.settings();
    await AsyncStorage.setItem(this.key('settings'), JSON.stringify({
      enabled: settings.enabled, calendarIds: [...new Set(calendarIds)], confirmed: true,
    }));
  }

  async setEnabled(enabled: boolean): Promise<void> {
    const settings = await this.settings();
    if (enabled && !settings.confirmed)
      throw new Error('Use Publish / Refresh Availability on this phone before enabling automatic updates.');
    await AsyncStorage.setItem(this.key('settings'), JSON.stringify({ ...settings, enabled }));
  }

  async synchronize(checkActive: () => void): Promise<void> {
    checkActive();
    await AsyncStorage.setItem(this.key('pending'), 'true');
    const mappings = new LocalEventMappingService(this.user.uid);
    const linked = Platform.OS === 'web' ? [] : await mappings.listFromServer();
    const settings = await this.settings();
    checkActive();
    if (linked.length || (settings.enabled && this.user.emailVerified && settings.calendarIds.length > 0)) {
      const permission = await Calendar.getCalendarPermissionsAsync();
      if (permission.status !== 'granted')
        throw new Error('Calendar sync needs calendar access. Enable it in phone Settings and retry.');
    }
    const invitations = linked.some((mapping) => mapping.eventOwnerId !== this.user.uid)
      ? await new InvitationService(this.user).list(true) : [];
    const repository = new EventRepository(this.user.uid);
    for (const mapping of linked) {
      checkActive();
      const ownerEvent = mapping.eventOwnerId === this.user.uid
        ? await repository.getFromServer(mapping.eventId) : null;
      const candidates = invitations.filter((invitation) =>
        invitation.eventId === mapping.eventId && invitation.ownerId === mapping.eventOwnerId);
      const invitation = candidates.find((item) =>
        item.eventStatus === 'active' && (item.status === 'going' || item.status === 'interested'))
        ?? candidates.find((item) => item.eventStatus === 'cancelled' || item.status === 'not_interested')
        ?? candidates[0];
      const event = ownerEvent ?? invitation;
      if (!event)
        throw new Error('A linked event could not be verified. No phone event was removed; check your account and retry.');
      const cancelled = ownerEvent ? ownerEvent.status === 'cancelled'
        : invitation?.eventStatus === 'cancelled' || invitation?.status === 'not_interested';
      // A pending invitation is never implicitly accepted, even if it has a stale mapping.
      if (!ownerEvent && invitation?.status === 'pending' && !cancelled) continue;
      const version = ownerEvent ? `owner:${ownerEvent.revision}` :
        `invitation:${invitation?.id}:${event.updatedAt.valueOf()}:${invitation?.responseUpdatedAt?.valueOf()}:${invitation?.status}`;
      const applied = await mappings.appliedVersion(mapping.eventId);
      checkActive();
      if (cancelled) {
        let exists = true;
        try {
          await Calendar.getEventAsync(mapping.localEventId);
        } catch (error) {
          if (!error || typeof error !== 'object' || !('code' in error) ||
              !['E_EVENT_NOT_FOUND', 'ERR_EVENT_NOT_FOUND'].includes(String(error.code))) throw error;
          console.info('A cancelled linked event is already absent from this phone.');
          exists = false;
        }
        checkActive();
        if (exists) await Calendar.deleteEventAsync(mapping.localEventId);
        checkActive();
        await mappings.remove(mapping.eventId);
      } else if (applied !== version) {
        await Calendar.updateEventAsync(mapping.localEventId, {
          title: event.title, startDate: event.startDate, endDate: event.endDate,
          location: event.location ?? '', notes: event.notes ?? '',
        });
        checkActive();
        await mappings.markApplied(mapping.eventId, version);
      }
    }
    checkActive();
    if (settings.enabled) {
      if (!this.user.emailVerified)
        throw new Error('Verify your email before automatically publishing availability.');
      await new AvailabilityService(this.user.uid).publish(settings.calendarIds, new Date(), checkActive);
    }
    checkActive();
    await AsyncStorage.removeItem(this.key('pending'));
  }
}
