import { expandPrivateBusyBlocks, PrivateBusyBlock, readPrivateBusySchedule } from '@/lib/privateBusyBlocks';

const weekly: PrivateBusyBlock = {
  id: 'commute',
  label: 'Private commute',
  kind: 'weekly',
  timeZone: 'America/Los_Angeles',
  startDate: '2027-03-08',
  endDate: null,
  weekdays: [1],
  startMinute: 9 * 60,
  endMinute: 10 * 60,
};

it('keeps recurring wall times in their original zone across daylight-saving changes', () => {
  expect(expandPrivateBusyBlocks([weekly], new Date('2027-03-08T00:00:00Z'), new Date('2027-03-16T00:00:00Z')))
    .toEqual([
      { startDate: new Date('2027-03-08T17:00:00Z'), endDate: new Date('2027-03-08T18:00:00Z') },
      { startDate: new Date('2027-03-15T16:00:00Z'), endDate: new Date('2027-03-15T17:00:00Z') },
    ]);
});

it('includes the previous day’s overnight occurrence and respects an inclusive end date', () => {
  const block: PrivateBusyBlock = {
    ...weekly, timeZone: 'UTC', startDate: '2027-03-08', endDate: '2027-03-08',
    weekdays: [1], startMinute: 23 * 60, endMinute: 60,
  };
  expect(expandPrivateBusyBlocks([block], new Date('2027-03-09T00:00:00Z'), new Date('2027-03-17T00:00:00Z')))
    .toEqual([{ startDate: new Date('2027-03-09T00:00:00Z'), endDate: new Date('2027-03-09T01:00:00Z') }]);
});

it('uses compatible daylight-saving disambiguation and refuses an inverted gap interval', () => {
  const sunday = { ...weekly, weekdays: [7], startDate: '2027-03-14', startMinute: 150, endMinute: 240 };
  expect(expandPrivateBusyBlocks([sunday], new Date('2027-03-14T00:00:00Z'), new Date('2027-03-15T00:00:00Z')))
    .toEqual([{ startDate: new Date('2027-03-14T10:30:00Z'), endDate: new Date('2027-03-14T11:00:00Z') }]);
  expect(() => expandPrivateBusyBlocks([{ ...sunday, endMinute: 180 }], new Date('2027-03-14T00:00:00Z'), new Date('2027-03-15T00:00:00Z')))
    .toThrow('daylight-saving');
  const autumn = { ...sunday, startDate: '2027-11-07', startMinute: 90, endMinute: 150 };
  expect(expandPrivateBusyBlocks([autumn], new Date('2027-11-07T00:00:00Z'), new Date('2027-11-08T00:00:00Z')))
    .toEqual([{ startDate: new Date('2027-11-07T08:30:00Z'), endDate: new Date('2027-11-07T10:30:00Z') }]);
});

it('clips one-time blocks and rejects malformed or duplicate private schedules', () => {
  const one: PrivateBusyBlock = {
    id: 'one', label: '', kind: 'once',
    startMillis: Date.parse('2027-01-01T22:00:00Z'), endMillis: Date.parse('2027-01-02T03:00:00Z'),
  };
  expect(expandPrivateBusyBlocks([one], new Date('2027-01-02T00:00:00Z'), new Date('2027-01-02T02:00:00Z')))
    .toEqual([{ startDate: new Date('2027-01-02T00:00:00Z'), endDate: new Date('2027-01-02T02:00:00Z') }]);
  expect(() => readPrivateBusySchedule({ revision: 1, blocks: [one, one] })).toThrow('invalid');
  expect(() => readPrivateBusySchedule({ revision: 1, blocks: [{ ...weekly, timeZone: 'not/a-zone' }] })).toThrow('invalid');
  expect(() => readPrivateBusySchedule({ revision: 1, blocks: [{ ...weekly, endDate: '2027-03-01' }] })).toThrow('invalid');
});
