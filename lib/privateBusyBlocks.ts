import { Temporal } from '@js-temporal/polyfill';
import type { BusyInterval } from '@/services/AvailabilityService';

type BlockBase = { id: string; label: string };
export type PrivateBusyBlock =
  | (BlockBase & { kind: 'once'; startMillis: number; endMillis: number })
  | (BlockBase & {
      kind: 'weekly';
      timeZone: string;
      startDate: string;
      endDate: string | null;
      weekdays: number[];
      startMinute: number;
      endMinute: number;
    });

export type PrivateBusySchedule = {
  revision: number;
  blocks: PrivateBusyBlock[];
};

function invalid(): never {
  throw new Error('A private busy block is invalid. Review your blocks before publishing.');
}

function plainDate(value: unknown): Temporal.PlainDate {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid();
  try {
    const date = Temporal.PlainDate.from(value);
    if (date.toString() !== value) invalid();
    return date;
  } catch {
    return invalid();
  }
}

function minute(value: unknown): value is number {
  return Number.isInteger(value) && typeof value === 'number' && value >= 0 && value < 1440;
}

export function readPrivateBusyBlock(value: unknown): PrivateBusyBlock {
  if (!value || typeof value !== 'object') invalid();
  const data = value as Record<string, unknown>;
  if (typeof data.id !== 'string' || !data.id || data.id.length > 100 ||
      typeof data.label !== 'string' || data.label.length > 100) invalid();
  const base = { id: data.id, label: data.label };
  if (data.kind === 'once') {
    if (typeof data.startMillis !== 'number' || typeof data.endMillis !== 'number' ||
        !Number.isSafeInteger(data.startMillis) || !Number.isSafeInteger(data.endMillis) ||
        !Number.isFinite(new Date(data.startMillis).valueOf()) ||
        !Number.isFinite(new Date(data.endMillis).valueOf()) || data.endMillis <= data.startMillis)
      invalid();
    return { ...base, kind: 'once', startMillis: data.startMillis, endMillis: data.endMillis };
  }
  if (data.kind !== 'weekly' || typeof data.timeZone !== 'string' ||
      !Array.isArray(data.weekdays) || data.weekdays.length < 1 || data.weekdays.length > 7 ||
      !data.weekdays.every((day) => Number.isInteger(day) && day >= 1 && day <= 7) ||
      new Set(data.weekdays).size !== data.weekdays.length ||
      !minute(data.startMinute) || !minute(data.endMinute))
    invalid();
  try {
    Temporal.Now.instant().toZonedDateTimeISO(data.timeZone);
  } catch {
    return invalid();
  }
  const start = plainDate(data.startDate);
  const end = data.endDate === null ? null : plainDate(data.endDate);
  if (end && Temporal.PlainDate.compare(end, start) < 0) invalid();
  return {
    ...base,
    kind: 'weekly',
    timeZone: data.timeZone,
    startDate: start.toString(),
    endDate: end?.toString() ?? null,
    weekdays: data.weekdays,
    startMinute: data.startMinute,
    endMinute: data.endMinute,
  };
}

export function readPrivateBusySchedule(value: unknown): PrivateBusySchedule {
  if (value === undefined) return { revision: 0, blocks: [] };
  if (!value || typeof value !== 'object') invalid();
  const data = value as Record<string, unknown>;
  if (!Number.isSafeInteger(data.revision) || typeof data.revision !== 'number' ||
      data.revision < 1 || !Array.isArray(data.blocks) || data.blocks.length > 100) invalid();
  const blocks = data.blocks.map(readPrivateBusyBlock);
  if (new Set(blocks.map((block) => block.id)).size !== blocks.length) invalid();
  return { revision: data.revision, blocks };
}

function zonedMillis(day: Temporal.PlainDate, minuteOfDay: number, timeZone: string): number {
  return day.toPlainDateTime({
    hour: Math.floor(minuteOfDay / 60),
    minute: minuteOfDay % 60,
  }).toZonedDateTime(timeZone, { disambiguation: 'compatible' }).epochMilliseconds;
}

export function expandPrivateBusyBlocks(
  blocks: PrivateBusyBlock[],
  windowStart: Date,
  windowEnd: Date,
): BusyInterval[] {
  if (!Number.isFinite(windowStart.valueOf()) || !Number.isFinite(windowEnd.valueOf()) ||
      windowEnd <= windowStart) throw new Error('Invalid availability window.');
  const result: BusyInterval[] = [];
  const append = (start: number, end: number) => {
    if (end <= start) throw new Error('A recurring block has invalid times on a daylight-saving transition. Adjust the block before publishing.');
    const clippedStart = Math.max(start, windowStart.valueOf());
    const clippedEnd = Math.min(end, windowEnd.valueOf());
    if (clippedEnd > clippedStart)
      result.push({ startDate: new Date(clippedStart), endDate: new Date(clippedEnd) });
  };
  for (const raw of blocks) {
    const block = readPrivateBusyBlock(raw);
    if (block.kind === 'once') {
      append(block.startMillis, block.endMillis);
      continue;
    }
    const first = Temporal.Instant.fromEpochMilliseconds(windowStart.valueOf())
      .toZonedDateTimeISO(block.timeZone).toPlainDate().subtract({ days: 1 });
    const last = Temporal.Instant.fromEpochMilliseconds(windowEnd.valueOf())
      .toZonedDateTimeISO(block.timeZone).toPlainDate();
    const starts = plainDate(block.startDate);
    const ends = block.endDate ? plainDate(block.endDate) : null;
    for (let day = first; Temporal.PlainDate.compare(day, last) <= 0; day = day.add({ days: 1 })) {
      if (Temporal.PlainDate.compare(day, starts) < 0 ||
          (ends && Temporal.PlainDate.compare(day, ends) > 0) ||
          !block.weekdays.includes(day.dayOfWeek)) continue;
      const endDay = block.endMinute <= block.startMinute ? day.add({ days: 1 }) : day;
      append(zonedMillis(day, block.startMinute, block.timeZone),
        zonedMillis(endDay, block.endMinute, block.timeZone));
    }
  }
  return result;
}
