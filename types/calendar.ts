import { Timestamp, DocumentData } from 'firebase/firestore';

export type InvitationStatus =
  'pending' | 'going' | 'interested' | 'not_interested';
export type EventStatus = 'active' | 'cancelled';

export interface EventAttendee {
  userId?: string;
  name?: string;
  email?: string;
  phoneNumber?: string;
}

export interface EventDetails {
  title: string;
  startDate: Date;
  endDate: Date;
  location?: string;
  notes?: string;
  attendees?: EventAttendee[];
}

export interface SavedEvent extends EventDetails {
  id: string;
  schemaVersion: 2;
  revision: number;
  ownerId: string;
  organizer: { name: string; email: string };
  status: EventStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface EventInvitation {
  id: string;
  schemaVersion: 2;
  eventId: string;
  ownerId: string;
  recipientUid: string | null;
  recipientEmail: string | null;
  recipientPhone: string | null;
  title: string;
  startDate: Date;
  endDate: Date;
  location: string;
  notes: string;
  organizer: { name: string; email: string };
  eventStatus: EventStatus;
  status: InvitationStatus;
  createdAt: Date;
  updatedAt: Date;
  responseUpdatedAt: Date | null;
}

export function readDate(value: unknown, field: string): Date {
  if (!(value instanceof Timestamp)) throw new Error(`Invalid stored ${field}`);
  return value.toDate();
}

function isOrganizer(value: unknown): value is SavedEvent['organizer'] {
  return (
    typeof value === 'object' &&
    value !== null &&
    'name' in value &&
    typeof value.name === 'string' &&
    'email' in value &&
    typeof value.email === 'string'
  );
}

function isAttendee(value: unknown): value is EventAttendee {
  return (
    typeof value === 'object' &&
    value !== null &&
    (!('userId' in value) || typeof value.userId === 'string') &&
    (!('name' in value) || typeof value.name === 'string') &&
    (!('email' in value) || typeof value.email === 'string') &&
    (!('phoneNumber' in value) || typeof value.phoneNumber === 'string')
  );
}

export function readEvent(id: string, data: DocumentData): SavedEvent {
  if (
    data.schemaVersion !== 2 ||
    !Number.isInteger(data.revision) ||
    data.revision < 1 ||
    typeof data.ownerId !== 'string' ||
    typeof data.title !== 'string' ||
    typeof data.location !== 'string' ||
    typeof data.notes !== 'string' ||
    !Array.isArray(data.attendees) ||
    !data.attendees.every(isAttendee) ||
    !isOrganizer(data.organizer) ||
    !['active', 'cancelled'].includes(data.status)
  ) {
    throw new Error('Unsupported or invalid event data');
  }
  return {
    id,
    schemaVersion: 2,
    revision: data.revision,
    ownerId: data.ownerId,
    title: data.title,
    startDate: readDate(data.startDate, 'start date'),
    endDate: readDate(data.endDate, 'end date'),
    location: data.location,
    notes: data.notes,
    attendees: data.attendees,
    organizer: data.organizer,
    status: data.status,
    createdAt: readDate(data.createdAt, 'creation date'),
    updatedAt: readDate(data.updatedAt, 'update date'),
  };
}

export function serializeEvent(event: SavedEvent) {
  return {
    schemaVersion: event.schemaVersion,
    revision: event.revision,
    ownerId: event.ownerId,
    title: event.title,
    startDate: Timestamp.fromDate(event.startDate),
    endDate: Timestamp.fromDate(event.endDate),
    location: event.location ?? '',
    notes: event.notes ?? '',
    attendees: event.attendees ?? [],
    organizer: event.organizer,
    status: event.status,
    createdAt: Timestamp.fromDate(event.createdAt),
    updatedAt: Timestamp.fromDate(event.updatedAt),
  };
}

export function readInvitation(
  id: string,
  data: DocumentData,
): EventInvitation {
  if (
    data.schemaVersion !== 2 ||
    typeof data.eventId !== 'string' ||
    typeof data.ownerId !== 'string' ||
    typeof data.title !== 'string' ||
    typeof data.location !== 'string' ||
    typeof data.notes !== 'string' ||
    ![data.recipientUid, data.recipientEmail, data.recipientPhone].every(
      (value) => value === null || typeof value === 'string',
    ) ||
    [data.recipientUid, data.recipientEmail, data.recipientPhone].filter(
      (value) => typeof value === 'string' && value.length > 0,
    ).length !== 1 ||
    !isOrganizer(data.organizer) ||
    !['active', 'cancelled'].includes(data.eventStatus) ||
    !['pending', 'going', 'interested', 'not_interested'].includes(data.status)
  ) {
    throw new Error('Unsupported or invalid invitation data');
  }
  return {
    id,
    schemaVersion: 2,
    eventId: data.eventId,
    ownerId: data.ownerId,
    recipientUid: data.recipientUid,
    recipientEmail: data.recipientEmail,
    recipientPhone: data.recipientPhone,
    title: data.title,
    startDate: readDate(data.startDate, 'invitation start date'),
    endDate: readDate(data.endDate, 'invitation end date'),
    location: data.location,
    notes: data.notes,
    organizer: data.organizer,
    eventStatus: data.eventStatus,
    status: data.status,
    createdAt: readDate(data.createdAt, 'invitation creation date'),
    updatedAt: readDate(data.updatedAt, 'invitation update date'),
    responseUpdatedAt:
      data.responseUpdatedAt === null
        ? null
        : readDate(data.responseUpdatedAt, 'response date'),
  };
}
