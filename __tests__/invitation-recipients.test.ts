import {
  deduplicateInvitees,
  invitationRecipient,
} from '@/lib/invitationRecipients';

it('deduplicates UID, normalized email and international phone delivery identities without guessing from names', () => {
  const result = deduplicateInvitees([
    { userId: 'guest', email: 'one@example.com' },
    { userId: 'guest', email: 'two@example.com' },
    { name: 'Same name', email: ' Email@Example.com ' },
    { name: 'Other name', email: 'email@example.com' },
    { phoneNumber: '+1 (555) 555-0123' },
    { phoneNumber: '+15555550123' },
    { name: 'Same name', email: 'different@example.com' },
  ]);
  expect(result).toHaveLength(4);
  expect(result.map((attendee) => invitationRecipient(attendee).key)).toEqual([
    'uid:guest',
    'email:email@example.com',
    'phone:+15555550123',
    'email:different@example.com',
  ]);
});

it('enforces the 100 unique recipient limit after deduplication', () => {
  const hundred = Array.from({ length: 100 }, (_, index) => ({
    email: `guest${index}@example.com`,
  }));
  expect(deduplicateInvitees([...hundred, ...hundred])).toHaveLength(100);
  expect(() =>
    deduplicateInvitees([...hundred, { email: 'extra@example.com' }]),
  ).toThrow('up to 100');
});

it('does not mutate source snapshots and rejects invalid recipients explicitly', () => {
  const member = Object.freeze({ name: 'Guest', email: ' Guest@Example.com ' });
  expect(deduplicateInvitees([member])).toEqual([
    { name: 'Guest', email: 'guest@example.com' },
  ]);
  expect(member.email).toBe(' Guest@Example.com ');
  expect(() => deduplicateInvitees([{ name: 'No delivery address' }])).toThrow(
    'email address',
  );
  expect(() => deduplicateInvitees([{ email: 'not-an-email' }])).toThrow(
    'Invalid email',
  );
  expect(() => deduplicateInvitees([{ phoneNumber: '5555550123' }])).toThrow(
    '+country code',
  );
});
