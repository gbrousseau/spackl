import { Platform } from 'react-native';
import * as Calendar from 'expo-calendar/legacy';
import { addDays, startOfDay } from 'date-fns';
import {
  collection, doc, getDocFromServer, getDocsFromServer, query, where,
  writeBatch, setDoc, deleteDoc, Timestamp, serverTimestamp, DocumentData,
} from 'firebase/firestore';
import { FIREBASE_FIRESTORE } from '@/firebaseConfig';
import { readDate } from '@/types/calendar';
import { ensureCalendarPermission } from './CalendarPermissionService';
import {
  expandPrivateBusyBlocks, PrivateBusyBlock, PrivateBusySchedule, readPrivateBusyBlock,
  readPrivateBusySchedule,
} from '@/lib/privateBusyBlocks';

export function privateBusyBlocksEnabled(): boolean {
  return process.env.EXPO_PUBLIC_PRIVATE_BUSY_BLOCKS_ENABLED === 'true';
}

export interface BusyInterval {
  startDate: Date;
  endDate: Date;
}

export interface Availability {
  windowStart: Date;
  windowEnd: Date;
  publishedAt: Date;
  blocks: BusyInterval[];
}

export interface SharingGrant {
  id: string;
  ownerId: string;
  recipientUid: string;
}

type AvailabilityEvent = Pick<Calendar.Event, 'startDate' | 'endDate'> &
  Partial<Pick<Calendar.Event, 'allDay' | 'availability' | 'status'>>;

export function grantId(ownerId: string, recipientUid: string): string {
  if (ownerId.includes('/') || recipientUid.includes('/'))
    throw new Error('This account ID cannot be used for sharing.');
  return `${ownerId}_${recipientUid}`;
}

export function busyIntervals(
  events: AvailabilityEvent[],
  windowStart: Date,
  windowEnd: Date,
): BusyInterval[] {
  const intervals: BusyInterval[] = [];
  for (const event of events) {
    if (event.availability === 'free' || event.status === 'canceled') continue;
    let start = new Date(event.startDate);
    let end = new Date(event.endDate);
    if (!Number.isFinite(start.valueOf()) || !Number.isFinite(end.valueOf()) || end <= start)
      throw new Error('A selected calendar contains invalid event dates. Fix that event before publishing.');
    if (event.allDay) {
      if (Platform.OS === 'android') {
        start = new Date(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());
        end = new Date(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
      } else {
        start = startOfDay(start);
        end = startOfDay(end);
      }
      if (end <= start)
        throw new Error('A selected calendar contains an invalid all-day event. Fix it before publishing.');
    }
    const clippedStart = new Date(Math.max(start.valueOf(), windowStart.valueOf()));
    const clippedEnd = new Date(Math.min(end.valueOf(), windowEnd.valueOf()));
    if (clippedEnd > clippedStart) intervals.push({ startDate: clippedStart, endDate: clippedEnd });
  }
  intervals.sort((a, b) => a.startDate.valueOf() - b.startDate.valueOf());
  const merged: BusyInterval[] = [];
  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    if (last && interval.startDate <= last.endDate) {
      last.endDate = new Date(Math.max(last.endDate.valueOf(), interval.endDate.valueOf()));
    } else {
      merged.push(interval);
    }
  }
  return merged;
}

export function dayAvailability(blocks: BusyInterval[], start: Date, end: Date) {
  const result: (BusyInterval & { busy: boolean })[] = [];
  let cursor = start;
  for (const block of blocks) {
    const from = new Date(Math.max(block.startDate.valueOf(), start.valueOf()));
    const to = new Date(Math.min(block.endDate.valueOf(), end.valueOf()));
    if (to <= from) continue;
    if (from > cursor) result.push({ startDate: cursor, endDate: from, busy: false });
    result.push({ startDate: from, endDate: to, busy: true });
    cursor = to;
  }
  if (cursor < end) result.push({ startDate: cursor, endDate: end, busy: false });
  return result;
}

function readGrant(id: string, data: DocumentData): SharingGrant {
  if (typeof data.ownerId !== 'string' || typeof data.recipientUid !== 'string' ||
      id !== grantId(data.ownerId, data.recipientUid))
    throw new Error('Invalid calendar sharing permission.');
  return { id, ownerId: data.ownerId, recipientUid: data.recipientUid };
}

export class AvailabilityService {
  constructor(private readonly userId: string) {
    if (!userId) throw new Error('Sign in before using calendar sharing.');
  }

  async calendars(): Promise<Calendar.Calendar[]> {
    if (Platform.OS === 'web') throw new Error('Publish availability from the Android or iOS app.');
    const permission = await ensureCalendarPermission();
    if (permission.status !== 'granted') throw new Error('Enable calendar access before publishing availability.');
    return Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
  }

  async selectedCalendars(): Promise<string[]> {
    const snapshot = await getDocFromServer(doc(FIREBASE_FIRESTORE, 'users', this.userId, 'sharing', 'settings'));
    if (!snapshot.exists()) return [];
    const ids: unknown = snapshot.data().calendarIds;
    if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string'))
      throw new Error('Invalid selected-calendar settings.');
    return ids;
  }

  private scheduleRef() {
    return doc(FIREBASE_FIRESTORE, 'users', this.userId, 'privateAvailability', 'schedule');
  }

  async privateSchedule(): Promise<PrivateBusySchedule> {
    if (!privateBusyBlocksEnabled()) throw new Error('Private busy blocks are not enabled in this build.');
    const snapshot = await getDocFromServer(this.scheduleRef());
    return readPrivateBusySchedule(snapshot.exists() ? snapshot.data() : undefined);
  }

  newPrivateBlockId(): string {
    return doc(collection(FIREBASE_FIRESTORE, 'users', this.userId, 'privateAvailabilityIds')).id;
  }

  async savePrivateBlock(
    block: PrivateBusyBlock,
    calendarIds: string[],
    expectedRevision: number,
    now = new Date(),
    checkActive: () => void = () => {},
  ): Promise<void> {
    const validated = readPrivateBusyBlock(block);
    await this.publishWithBlockChange(calendarIds, now, checkActive, (schedule) => {
      if (schedule.revision !== expectedRevision) throw new Error('Your blocks changed on another device. Reload and retry.');
      const index = schedule.blocks.findIndex((item) => item.id === validated.id);
      if (index < 0 && schedule.blocks.length >= 100) throw new Error('You can save up to 100 private busy blocks.');
      const blocks = [...schedule.blocks];
      if (index < 0) blocks.push(validated);
      else blocks[index] = validated;
      return blocks;
    });
  }

  async deletePrivateBlock(
    id: string,
    calendarIds: string[],
    expectedRevision: number,
    now = new Date(),
    checkActive: () => void = () => {},
  ): Promise<void> {
    await this.publishWithBlockChange(calendarIds, now, checkActive, (schedule) => {
      if (schedule.revision !== expectedRevision) throw new Error('Your blocks changed on another device. Reload and retry.');
      if (!schedule.blocks.some((block) => block.id === id)) throw new Error('This block changed on another device. Reload and retry.');
      return schedule.blocks.filter((block) => block.id !== id);
    });
  }

  async grants(direction: 'outgoing' | 'incoming'): Promise<SharingGrant[]> {
    const snapshot = await getDocsFromServer(query(
      collection(FIREBASE_FIRESTORE, 'sharingGrants'),
      where(direction === 'outgoing' ? 'ownerId' : 'recipientUid', '==', this.userId),
    ));
    return snapshot.docs.map((item) => readGrant(item.id, item.data()));
  }

  async share(recipientUid: string): Promise<void> {
    if (!recipientUid || recipientUid === this.userId) throw new Error('Choose another matched Spackl contact.');
    const ref = doc(FIREBASE_FIRESTORE, 'sharingGrants', grantId(this.userId, recipientUid));
    await setDoc(ref, { ownerId: this.userId, recipientUid });
  }

  async revoke(recipientUid: string): Promise<void> {
    await deleteDoc(doc(FIREBASE_FIRESTORE, 'sharingGrants', grantId(this.userId, recipientUid)));
  }

  async publish(calendarIds: string[], now = new Date(), checkActive: () => void = () => {}): Promise<void> {
    await this.publishWithBlockChange(calendarIds, now, checkActive);
  }

  private async publishWithBlockChange(
    calendarIds: string[],
    now: Date,
    checkActive: () => void,
    change?: (schedule: PrivateBusySchedule) => PrivateBusyBlock[],
  ): Promise<void> {
    checkActive();
    if (change && !privateBusyBlocksEnabled()) throw new Error('Private busy blocks are not enabled in this build.');
    const schedule = privateBusyBlocksEnabled() ? await this.privateSchedule() : { revision: 0, blocks: [] };
    const ref = doc(FIREBASE_FIRESTORE, 'availability', this.userId);
    const nextRevision = schedule.revision + (change ? 1 : 0);
    const previous = nextRevision ? await getDocFromServer(ref) : null;
    if (change) {
      const publishedIds = await this.selectedCalendars();
      const localIds = [...new Set(calendarIds)].sort();
      if (JSON.stringify([...new Set(publishedIds)].sort()) !== JSON.stringify(localIds))
        throw new Error('This phone has not confirmed the current published calendar selection. Open Calendar Sharing and publish your selection on this phone first; the block was not saved.');
    }
    const privateBlocks = change ? change(schedule) : schedule.blocks;
    if (!calendarIds.length && !privateBlocks.length && !change && schedule.revision === 0 && !privateBusyBlocksEnabled())
      throw new Error('Select at least one calendar or add a private busy block before publishing.');
    if (calendarIds.length) {
      const calendars = await this.calendars();
      if (calendarIds.some((id) => !calendars.some((calendar) => calendar.id === id)))
        throw new Error('A selected calendar is no longer available. Review your selection.');
    }
    const windowStart = startOfDay(now);
    const windowEnd = addDays(windowStart, 90);
    const events = calendarIds.length
      ? await Calendar.getEventsAsync([...new Set(calendarIds)], windowStart, windowEnd)
      : [];
    const privateIntervals = expandPrivateBusyBlocks(privateBlocks, windowStart, windowEnd);
    const blocks = busyIntervals([...events, ...privateIntervals], windowStart, windowEnd);
    const old = await getDocsFromServer(collection(ref, 'blocks'));
    if (old.size + blocks.length + 2 + (change ? 1 : 0) > 450)
      throw new Error('Too many busy intervals to publish atomically. Select fewer calendars and try again.');
    const batch = writeBatch(FIREBASE_FIRESTORE);
    const publishedAt = serverTimestamp();
    const replacementIds = new Set(blocks.map((_, index) => `busy-${index}`));
    old.docs.filter((item) => !replacementIds.has(item.id)).forEach((item) => batch.delete(item.ref));
    batch.set(ref, {
      windowStart: Timestamp.fromDate(windowStart),
      windowEnd: Timestamp.fromDate(windowEnd),
      publishedAt,
      ...(nextRevision ? {
        scheduleRevision: nextRevision,
        previousPublishedAt: previous?.exists() ? previous.data().publishedAt : null,
      } : {}),
    });
    blocks.forEach((block, index) => batch.set(doc(ref, 'blocks', `busy-${index}`), {
      startDate: Timestamp.fromDate(block.startDate),
      endDate: Timestamp.fromDate(block.endDate),
      publishedAt,
    }));
    batch.set(doc(FIREBASE_FIRESTORE, 'users', this.userId, 'sharing', 'settings'), {
      calendarIds: [...new Set(calendarIds)],
    });
    if (change) batch.set(this.scheduleRef(), { revision: nextRevision, blocks: privateBlocks });
    checkActive();
    try {
      await batch.commit();
    } catch (error) {
      if (!change) throw error;
      throw new Error('Could not confirm whether the block was saved and published. Reload blocks before retrying.', { cause: error });
    }
  }

  async read(ownerId: string): Promise<Availability | null> {
    const ref = doc(FIREBASE_FIRESTORE, 'availability', ownerId);
    const snapshot = await getDocFromServer(ref);
    if (!snapshot.exists()) return null;
    const data = snapshot.data();
    const windowStart = readDate(data.windowStart, 'availability start');
    const windowEnd = readDate(data.windowEnd, 'availability end');
    const publishedAt = readDate(data.publishedAt, 'availability publication');
    if (windowEnd <= windowStart) throw new Error('Invalid availability window.');
    const entries = await getDocsFromServer(collection(ref, 'blocks'));
    const blocks = entries.docs.map((entry) => {
      const block = entry.data();
      if (readDate(block.publishedAt, 'busy publication').valueOf() !== publishedAt.valueOf())
        throw new Error('Availability changed while loading. Refresh to view the latest publication.');
      const startDate = readDate(block.startDate, 'busy start');
      const endDate = readDate(block.endDate, 'busy end');
      if (startDate < windowStart || endDate > windowEnd || endDate <= startDate)
        throw new Error('Invalid shared busy interval.');
      return { startDate, endDate };
    }).sort((a, b) => a.startDate.valueOf() - b.startDate.valueOf());
    // The snapshot can change between the two reads. Reject mixed publications.
    const latest = await getDocFromServer(ref);
    if (!latest.exists() || readDate(latest.data().publishedAt, 'availability publication').valueOf() !== publishedAt.valueOf())
      throw new Error('Availability changed while loading. Refresh to view the latest publication.');
    return { windowStart, windowEnd, publishedAt, blocks };
  }
}
