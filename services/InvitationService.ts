import { Platform } from 'react-native';
import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  query,
  where,
  runTransaction,
  Timestamp,
  onSnapshot,
} from 'firebase/firestore';
import * as Calendar from 'expo-calendar/legacy';
import { FIREBASE_FIRESTORE } from '@/firebaseConfig';
import {
  EventInvitation,
  InvitationStatus,
  readInvitation,
} from '@/types/calendar';
import { LocalEventMappingService, runCalendarWork } from './LocalEventMappingService';
import { writableCalendar } from './EventService';

type Recipient = Pick<User, 'uid' | 'email' | 'emailVerified' | 'phoneNumber'>;

export class InvitationService {
  constructor(private readonly user: Recipient) {
    if (!user.uid) throw new Error('User ID is required');
  }

  private recipientQueries() {
    const invitations = collection(FIREBASE_FIRESTORE, 'invitations');
    const filters = [where('recipientUid', '==', this.user.uid)];
    if (this.user.phoneNumber)
      filters.push(where('recipientPhone', '==', this.user.phoneNumber));
    if (this.user.emailVerified && this.user.email) {
      filters.push(
        where('recipientEmail', '==', this.user.email.toLowerCase()),
      );
    }
    return filters.map((filter) => query(invitations, filter));
  }

  async list(fromServer = false): Promise<EventInvitation[]> {
    const snapshots = await Promise.all(
      this.recipientQueries().map((recipientQuery) =>
        (fromServer ? getDocsFromServer : getDocs)(recipientQuery)),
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

  subscribePendingCount(onCount: (count: number) => void, onError: (error: unknown) => void): () => void {
    const queries = this.recipientQueries();
    const results = new Map<number, EventInvitation[]>();
    const subscriptions: (() => void)[] = [];
    let active = true;
    const stop = () => {
      active = false;
      subscriptions.forEach((unsubscribe) => unsubscribe());
    };
    const fail = (error: unknown) => {
      if (!active) return;
      stop();
      onError(error);
    };
    try {
      queries.forEach((recipientQuery, index) => {
        if (!active) return;
        const unsubscribe = onSnapshot(recipientQuery, (snapshot) => {
          if (!active) return;
          let invitations: EventInvitation[];
          try {
            invitations = snapshot.docs.map((item) => readInvitation(item.id, item.data()));
          } catch (error) {
            fail(error);
            return;
          }
          results.set(index, invitations);
          if (results.size !== queries.length) return;
          const unique = new Map<string, EventInvitation>();
          results.forEach((items) => items.forEach((item) => unique.set(item.id, item)));
          onCount([...unique.values()].filter((item) =>
            item.status === 'pending' && item.eventStatus === 'active').length);
        }, fail);
        if (active) subscriptions.push(unsubscribe);
        else unsubscribe();
      });
    } catch (error) {
      fail(error);
    }
    return stop;
  }

  async get(id: string, fromServer = false): Promise<EventInvitation | null> {
    const snapshot = await (fromServer ? getDocFromServer : getDoc)(doc(FIREBASE_FIRESTORE, 'invitations', id));
    return snapshot.exists()
      ? readInvitation(snapshot.id, snapshot.data())
      : null;
  }

  async getByLocalEventId(localEventId: string): Promise<EventInvitation | null> {
    const mapping = await new LocalEventMappingService(this.user.uid).findByLocalId(localEventId);
    if (!mapping || mapping.eventOwnerId === this.user.uid) return null;
    const invitations = await this.list();
    const invitation = invitations.find((item) =>
      item.eventId === mapping.eventId && item.ownerId === mapping.eventOwnerId);
    if (!invitation) throw new Error('The invitation linked to this calendar event could not be found.');
    return invitation;
  }

  async respond(id: string, status: InvitationStatus, checkActive: () => void = () => {}): Promise<void> {
    return runCalendarWork(() => this.saveResponse(id, status, checkActive));
  }

  private async saveResponse(id: string, status: InvitationStatus, checkActive: () => void): Promise<void> {
    checkActive();
    const ref = doc(FIREBASE_FIRESTORE, 'invitations', id);
    const invitation = await runTransaction(
      FIREBASE_FIRESTORE,
      async (transaction) => {
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists()) throw new Error('Invitation not found');
        const current = readInvitation(snapshot.id, snapshot.data());
        checkActive();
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
      checkActive();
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
          checkActive();
          const localEventId = await Calendar.createEventAsync(
            calendar.id,
            details,
          );
          try {
            checkActive();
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
