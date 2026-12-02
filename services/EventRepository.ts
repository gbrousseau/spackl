import {
  collection,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  Timestamp,
} from 'firebase/firestore';
import { FIREBASE_FIRESTORE } from '@/firebaseConfig';
import {
  EventAttendee,
  SavedEvent,
  readEvent,
  serializeEvent,
} from '@/types/calendar';
import {
  LocalEventMapping,
  LocalEventMappingService,
} from './LocalEventMappingService';

export function invitationRecipient(attendee: EventAttendee) {
  const recipientUid = attendee.userId || null;
  const recipientEmail = attendee.email?.trim().toLowerCase() || null;
  const recipientPhone = attendee.phoneNumber?.replace(/[\s().-]/g, '') || null;
  if (
    !recipientUid &&
    !recipientEmail &&
    (!recipientPhone || !/^\+[1-9]\d{6,14}$/.test(recipientPhone))
  ) {
    throw new Error(
      'Invitees need an email address or an international phone number including +country code.',
    );
  }
  // Use one verified delivery address, not every address belonging to a contact.
  if (recipientUid)
    return {
      key: `uid:${recipientUid}`,
      recipientUid,
      recipientEmail: null,
      recipientPhone: null,
    };
  if (recipientEmail)
    return {
      key: `email:${recipientEmail}`,
      recipientUid: null,
      recipientEmail,
      recipientPhone: null,
    };
  return {
    key: `phone:${recipientPhone}`,
    recipientUid: null,
    recipientEmail: null,
    recipientPhone,
  };
}

export class EventRepository {
  constructor(private readonly userId: string) {
    if (!userId) throw new Error('User ID is required');
  }

  private events() {
    return collection(FIREBASE_FIRESTORE, 'users', this.userId, 'events');
  }

  newId(): string {
    return doc(this.events()).id;
  }

  async get(eventId: string): Promise<SavedEvent | null> {
    const snapshot = await getDoc(doc(this.events(), eventId));
    return snapshot.exists() ? readEvent(snapshot.id, snapshot.data()) : null;
  }

  async list(): Promise<SavedEvent[]> {
    const snapshot = await getDocs(this.events());
    return snapshot.docs.map((item) => readEvent(item.id, item.data()));
  }

  async save(
    event: SavedEvent,
    previous: SavedEvent | null,
    mapping?: LocalEventMapping,
  ): Promise<void> {
    if (event.ownerId !== this.userId)
      throw new Error("Cannot save another user's event");
    const eventRef = doc(this.events(), event.id);
    const mappingRef = mapping
      ? await new LocalEventMappingService(this.userId).reference(event.id)
      : null;
    const recipients = new Map(
      [...(previous?.attendees ?? []), ...(event.attendees ?? [])].map(
        (attendee) => {
          const recipient = invitationRecipient(attendee);
          return [recipient.key, recipient] as const;
        },
      ),
    );
    const activeKeys = new Set(
      (event.attendees ?? []).map(
        (attendee) => invitationRecipient(attendee).key,
      ),
    );
    const invitations = [...recipients.values()].map(
      ({ key, ...recipient }) => ({
        key,
        recipient,
        ref: doc(
          FIREBASE_FIRESTORE,
          'invitations',
          `${event.id}_${encodeURIComponent(key)}`,
        ),
      }),
    );

    await runTransaction(FIREBASE_FIRESTORE, async (transaction) => {
      const current = await transaction.get(eventRef);
      if (previous) {
        if (
          !current.exists() ||
          readEvent(current.id, current.data()).revision !== previous.revision
        ) {
          throw new Error(
            'This event changed on another device. Reload it before saving.',
          );
        }
      } else if (current.exists()) {
        throw new Error('Event already exists');
      }
      const snapshots = await Promise.all(
        invitations.map((invitation) => transaction.get(invitation.ref)),
      );
      transaction.set(eventRef, serializeEvent(event));
      invitations.forEach((invitation, index) => {
        const existing = snapshots[index];
        if (!activeKeys.has(invitation.key)) {
          if (existing.exists()) {
            transaction.update(invitation.ref, {
              eventStatus: 'cancelled',
              updatedAt: Timestamp.fromDate(event.updatedAt),
            });
          }
          return;
        }
        const fields = {
          schemaVersion: 2,
          ownerId: this.userId,
          eventId: event.id,
          ...invitation.recipient,
          title: event.title,
          startDate: Timestamp.fromDate(event.startDate),
          endDate: Timestamp.fromDate(event.endDate),
          location: event.location ?? '',
          notes: event.notes ?? '',
          organizer: event.organizer,
          eventStatus: event.status,
          updatedAt: Timestamp.fromDate(event.updatedAt),
        };
        if (existing.exists()) {
          // RSVP fields belong to the recipient and must survive organizer edits.
          transaction.update(invitation.ref, fields);
        } else {
          transaction.set(invitation.ref, {
            ...fields,
            status: 'pending',
            createdAt: Timestamp.fromDate(event.createdAt),
            responseUpdatedAt: null,
          });
        }
      });
      if (mappingRef && mapping)
        transaction.set(mappingRef, {
          ...mapping,
          updatedAt: Timestamp.fromDate(event.updatedAt),
        });
    });
  }
}
