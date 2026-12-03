import { Platform } from 'react-native';
import * as Calendar from 'expo-calendar/legacy';
import { EventDetails, SavedEvent } from '@/types/calendar';
import { EventRepository } from './EventRepository';
import { deduplicateInvitees } from '@/lib/invitationRecipients';
import {
  LocalEventMappingService,
  LocalEventMapping,
} from './LocalEventMappingService';

export type { EventDetails, SavedEvent } from '@/types/calendar';

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class EventService {
  private readonly repository: EventRepository;
  private readonly mappings: LocalEventMappingService;

  constructor(
    private readonly userId: string,
    private readonly organizer = { name: 'Organizer', email: '' },
    private readonly checkActive: () => void = () => {},
  ) {
    if (!userId) throw new Error('User ID is required');
    this.repository = new EventRepository(userId);
    this.mappings = new LocalEventMappingService(userId);
  }

  private validate(details: EventDetails): void {
    if (!details.title?.trim())
      throw new ValidationError('Event title is required');
    if (details.title.length > 100)
      throw new ValidationError('Event title cannot exceed 100 characters');
    if (
      !(details.startDate instanceof Date) ||
      !Number.isFinite(details.startDate.valueOf())
    ) {
      throw new ValidationError('Valid start date is required');
    }
    if (
      !(details.endDate instanceof Date) ||
      !Number.isFinite(details.endDate.valueOf())
    ) {
      throw new ValidationError('Valid end date is required');
    }
    if (details.endDate <= details.startDate)
      throw new ValidationError('End date must be after start date');
    if (details.notes && details.notes.length > 1000)
      throw new ValidationError('Notes cannot exceed 1000 characters');
    try {
      deduplicateInvitees(details.attendees ?? []);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      throw new ValidationError(error.message);
    }
  }

  private clean(details: EventDetails): EventDetails {
    return {
      title: details.title.trim(),
      startDate: details.startDate,
      endDate: details.endDate,
      location: details.location ?? '',
      notes: details.notes ?? '',
      attendees: deduplicateInvitees(details.attendees ?? []).map((attendee) => ({
        ...(attendee.userId ? { userId: attendee.userId } : {}),
        ...(attendee.name ? { name: attendee.name } : {}),
        ...(attendee.email
          ? { email: attendee.email.trim().toLowerCase() }
          : {}),
        ...(attendee.phoneNumber ? { phoneNumber: attendee.phoneNumber } : {}),
      })),
    };
  }

  private localDetails(details: EventDetails) {
    return {
      title: details.title,
      startDate: details.startDate,
      endDate: details.endDate,
      location: details.location ?? '',
      notes: details.notes ?? '',
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      availability: Calendar.Availability.BUSY,
    };
  }

  private async updatePhoneEvent(
    localEventId: string,
    event: EventDetails,
  ): Promise<void> {
    try {
      this.checkActive();
      await Calendar.updateEventAsync(localEventId, this.localDetails(event));
    } catch (error) {
      throw new Error(
        'Event updated in Firebase, but the phone calendar could not be updated. Retry to update this phone.',
        { cause: error },
      );
    }
  }

  async saveEvent(details: EventDetails): Promise<SavedEvent> {
    this.checkActive();
    this.validate(details);
    const now = new Date();
    const event: SavedEvent = {
      ...this.clean(details),
      id: this.repository.newId(),
      schemaVersion: 2,
      revision: 1,
      ownerId: this.userId,
      organizer: this.organizer,
      createdAt: now,
      updatedAt: now,
      status: 'active',
    };
    let mapping: LocalEventMapping | undefined;
    if (Platform.OS !== 'web') {
      const calendar = await writableCalendar();
      this.checkActive();
      const localEventId = await Calendar.createEventAsync(
        calendar.id,
        this.localDetails(event),
      );
      mapping = {
        eventId: event.id,
        eventOwnerId: this.userId,
        localEventId,
        localCalendarId: calendar.id,
      };
    }
    try {
      this.checkActive();
      await this.repository.save(event, null, mapping);
    } catch (error) {
      if (mapping) {
        try {
          await Calendar.deleteEventAsync(mapping.localEventId);
        } catch (rollbackError) {
          console.error(
            'Could not roll back local event after cloud save failed:',
            rollbackError,
          );
          throw new Error(
            'Cloud save failed and the local event could not be removed. Remove it from your calendar before retrying.',
            { cause: error },
          );
        }
      }
      throw error;
    }
    return event;
  }

  async getEvent(eventId: string): Promise<SavedEvent | null> {
    return this.repository.get(eventId);
  }

  async getEventByLocalId(localEventId: string): Promise<SavedEvent | null> {
    const mapping = await this.mappings.findByLocalId(localEventId);
    return mapping?.eventOwnerId === this.userId
      ? this.repository.get(mapping.eventId)
      : null;
  }

  async updateEvent(
    eventId: string,
    details: Partial<EventDetails>,
  ): Promise<SavedEvent> {
    this.checkActive();
    const previous = await this.repository.get(eventId);
    if (!previous || previous.status === 'cancelled')
      throw new Error('Active event not found');
    const merged = { ...previous, ...details };
    this.validate(merged);
    const updated: SavedEvent = {
      ...previous,
      ...this.clean(merged),
      revision: previous.revision + 1,
      updatedAt: new Date(),
    };
    this.checkActive();
    await this.repository.save(updated, previous);
    if (Platform.OS !== 'web') {
      const mapping = await this.mappings.get(eventId);
      if (mapping) {
        await this.updatePhoneEvent(mapping.localEventId, updated);
        await this.mappings.markApplied(updated.id, `owner:${updated.revision}`);
      }
    }
    return updated;
  }

  async updateEventByLocalId(
    localEventId: string,
    details: Partial<EventDetails>,
  ): Promise<SavedEvent> {
    this.checkActive();
    const mapping = await this.mappings.findByLocalId(localEventId);
    if (mapping) {
      if (mapping.eventOwnerId !== this.userId)
        throw new Error('Only the organizer can edit an invited event');
      return this.updateEvent(mapping.eventId, details);
    }
    const local = await Calendar.getEventAsync(localEventId);
    const merged = {
      title: local.title,
      startDate: new Date(local.startDate),
      endDate: new Date(local.endDate),
      location: local.location ?? '',
      notes: local.notes ?? '',
      ...details,
    };
    this.validate(merged);
    const now = new Date();
    const event: SavedEvent = {
      ...this.clean(merged),
      id: this.repository.newId(),
      schemaVersion: 2,
      revision: 1,
      ownerId: this.userId,
      organizer: this.organizer,
      createdAt: now,
      updatedAt: now,
      status: 'active',
    };
    this.checkActive();
    await this.repository.save(event, null, {
      eventId: event.id,
      eventOwnerId: this.userId,
      localEventId,
      localCalendarId: local.calendarId,
    });
    await this.updatePhoneEvent(localEventId, event);
    await this.mappings.markApplied(event.id, `owner:${event.revision}`);
    return event;
  }

  async deleteEvent(eventId: string): Promise<void> {
    this.checkActive();
    const event = await this.repository.get(eventId);
    if (!event) throw new Error('Event not found');
    this.checkActive();
    await this.repository.save(
      {
        ...event,
        status: 'cancelled',
        revision: event.revision + 1,
        updatedAt: new Date(),
      },
      event,
    );
    if (Platform.OS !== 'web') {
      const mapping = await this.mappings.get(eventId);
      if (mapping) {
        try {
          this.checkActive();
          await Calendar.deleteEventAsync(mapping.localEventId);
          this.checkActive();
          await this.mappings.remove(eventId);
        } catch (error) {
          throw new Error(
            'Event cancelled in Firebase, but the phone calendar could not be updated. Retry to remove it from this phone.',
            { cause: error },
          );
        }
      }
    }
  }

  async deleteEventByLocalId(localEventId: string): Promise<void> {
    this.checkActive();
    const mapping = await this.mappings.findByLocalId(localEventId);
    if (!mapping) {
      this.checkActive();
      await Calendar.deleteEventAsync(localEventId);
    } else if (mapping.eventOwnerId === this.userId) {
      await this.deleteEvent(mapping.eventId);
    } else {
      throw new Error(
        "Respond to this event from Invitations instead of deleting the organizer's event",
      );
    }
  }
}

export async function writableCalendar() {
  const { status } = await Calendar.requestCalendarPermissionsAsync();
  if (status !== 'granted') throw new Error('Calendar permission was denied');
  const calendars = await Calendar.getCalendarsAsync(
    Calendar.EntityTypes.EVENT,
  );
  const calendar =
    calendars.find((item) => item.isPrimary && item.allowsModifications) ??
    calendars.find((item) => item.allowsModifications);
  if (!calendar) throw new Error('No writable calendar found');
  return calendar;
}
