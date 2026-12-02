import { Platform } from 'react-native';
import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  runTransaction,
  Timestamp,
} from 'firebase/firestore';
import * as Calendar from 'expo-calendar/legacy';
import { FIREBASE_FIRESTORE } from '@/firebaseConfig';
import {
  EventInvitation,
  InvitationStatus,
  readInvitation,
} from '@/types/calendar';
import { LocalEventMappingService } from './LocalEventMappingService';
import { writableCalendar } from './EventService';

type Recipient = Pick<User, 'uid' | 'email' | 'emailVerified' | 'phoneNumber'>;

export class InvitationService {
  constructor(private readonly user: Recipient) {
    if (!user.uid) throw new Error('User ID is required');
  }

  async list(): Promise<EventInvitation[]> {
    const invitations = collection(FIREBASE_FIRESTORE, 'invitations');
    const filters = [where('recipientUid', '==', this.user.uid)];
    if (this.user.phoneNumber)
      filters.push(where('recipientPhone', '==', this.user.phoneNumber));
    if (this.user.emailVerified && this.user.email) {
      filters.push(
        where('recipientEmail', '==', this.user.email.toLowerCase()),
      );
    }
    const snapshots = await Promise.all(
      filters.map((filter) => getDocs(query(invitations, filter))),
    );
    const unique = new Map<string, EventInvitation>();
    for (const snapshot of snapshots) {
      for (const item of snapshot.docs)
        unique.set(item.id, readInvitation(item.id, item.data()));
    }
    return [...unique.values()].sort(
      (a, b) => b.createdAt.valueOf() - a.createdAt.valueOf(),
    );
  }

  async get(id: string): Promise<EventInvitation | null> {
    const snapshot = await getDoc(doc(FIREBASE_FIRESTORE, 'invitations', id));
    return snapshot.exists()
      ? readInvitation(snapshot.id, snapshot.data())
      : null;
  }

  async respond(id: string, status: InvitationStatus): Promise<void> {
    const ref = doc(FIREBASE_FIRESTORE, 'invitations', id);
    const invitation = await runTransaction(
      FIREBASE_FIRESTORE,
      async (transaction) => {
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists()) throw new Error('Invitation not found');
        const current = readInvitation(snapshot.id, snapshot.data());
        if (current.eventStatus === 'cancelled')
          throw new Error(
            'This invitation has been cancelled by its organizer',
          );
        transaction.update(ref, {
          status,
          responseUpdatedAt: Timestamp.fromDate(new Date()),
        });
        return current;
      },
    );
    if (Platform.OS === 'web') return;

    const mappings = new LocalEventMappingService(this.user.uid);
    try {
      const mapping = await mappings.get(invitation.eventId);
      if (status === 'going' || status === 'interested') {
        if (invitation.ownerId === this.user.uid) return;
        const details = {
          title: invitation.title,
          startDate: invitation.startDate,
          endDate: invitation.endDate,
          location: invitation.location,
          notes: invitation.notes,
        };
        if (mapping) {
          await Calendar.updateEventAsync(mapping.localEventId, details);
        } else {
          const calendar = await writableCalendar();
          const localEventId = await Calendar.createEventAsync(
            calendar.id,
            details,
          );
          try {
            await mappings.save({
              eventId: invitation.eventId,
              eventOwnerId: invitation.ownerId,
              localEventId,
              localCalendarId: calendar.id,
            });
          } catch (error) {
            await Calendar.deleteEventAsync(localEventId);
            throw error;
          }
        }
      } else if (mapping && mapping.eventOwnerId !== this.user.uid) {
        await Calendar.deleteEventAsync(mapping.localEventId);
        await mappings.remove(invitation.eventId);
      }
    } catch (error) {
      throw new Error(
        'Your response was saved, but the phone calendar could not be updated. Check calendar access and retry your response.',
        { cause: error },
      );
    }
  }
}
