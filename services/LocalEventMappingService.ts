import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  Timestamp,
  deleteDoc,
  setDoc,
} from 'firebase/firestore';
import { FIREBASE_FIRESTORE } from '@/firebaseConfig';

export interface LocalEventMapping {
  eventId: string;
  eventOwnerId: string;
  localEventId: string;
  localCalendarId: string;
}

let installationId: Promise<string> | undefined;

function getInstallationId(): Promise<string> {
  if (!installationId) {
    installationId = (async () => {
      const key = 'spackl_installation_id';
      const existing = await AsyncStorage.getItem(key);
      if (existing) return existing;
      const id = doc(collection(FIREBASE_FIRESTORE, 'installationIds')).id;
      await AsyncStorage.setItem(key, id);
      return id;
    })().catch((error) => {
      installationId = undefined;
      throw error;
    });
  }
  return installationId;
}

export class LocalEventMappingService {
  constructor(private readonly userId: string) {
    if (!userId) throw new Error('User ID is required');
  }

  private async mappings() {
    const deviceId = await getInstallationId();
    return collection(
      FIREBASE_FIRESTORE,
      'users',
      this.userId,
      'devices',
      deviceId,
      'eventMappings',
    );
  }

  async reference(eventId: string) {
    return doc(await this.mappings(), eventId);
  }

  async get(eventId: string): Promise<LocalEventMapping | null> {
    const snapshot = await getDoc(await this.reference(eventId));
    return snapshot.exists() ? this.read(snapshot.id, snapshot.data()) : null;
  }

  async findByLocalId(localEventId: string): Promise<LocalEventMapping | null> {
    const snapshot = await getDocs(
      query(await this.mappings(), where('localEventId', '==', localEventId)),
    );
    if (snapshot.size > 1)
      throw new Error('Multiple cloud events are linked to this local event');
    const match = snapshot.docs[0];
    return match ? this.read(match.id, match.data()) : null;
  }

  async save(mapping: LocalEventMapping): Promise<void> {
    await setDoc(await this.reference(mapping.eventId), {
      ...mapping,
      updatedAt: Timestamp.fromDate(new Date()),
    });
  }

  async remove(eventId: string): Promise<void> {
    await deleteDoc(await this.reference(eventId));
  }

  private read(
    eventId: string,
    data: Record<string, unknown>,
  ): LocalEventMapping {
    if (
      data.eventId !== eventId ||
      typeof data.eventOwnerId !== 'string' ||
      typeof data.localEventId !== 'string' ||
      typeof data.localCalendarId !== 'string'
    ) {
      throw new Error('Invalid local calendar mapping');
    }
    return {
      eventId,
      eventOwnerId: data.eventOwnerId,
      localEventId: data.localEventId,
      localCalendarId: data.localCalendarId,
    };
  }
}
