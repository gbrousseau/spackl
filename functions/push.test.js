import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  changeKind,
  deliverInvitation,
  hash,
  invitationMessage,
  resolveRecipient,
  setDevice,
} from './push.js';
import { setPushDevice } from './index.js';

const now = Date.now();
const timestamp = (milliseconds) => ({
  milliseconds,
  toMillis: () => milliseconds,
});
const invitationId = 'event_email%3Ab%40example.com';
const after = {
  schemaVersion: 2,
  ownerId: 'A',
  eventId: 'event',
  recipientUid: 'B',
  status: 'pending',
  eventStatus: 'active',
  updatedAt: timestamp(now),
  title: 'Private title',
  location: 'Secret place',
  notes: 'Private notes',
  organizer: { name: 'Private name', email: 'private@example.com' },
};

function fixture() {
  const records = new Map();
  const ref = (path) => ({
    path,
    id: path.split('/').at(-1),
    set: async (value) => {
      records.set(path, value);
    },
  });
  const snapshot = (reference) => ({
    id: reference.id,
    ref: reference,
    data: () => records.get(reference.path),
  });
  const db = {
    doc: ref,
    collection: () => ({
      where: (_field, _operator, uid) => ({
        get: async () => ({
          docs: [...records]
            .filter(
              ([key, value]) =>
                key.startsWith('pushDevices/') && value.ownerId === uid,
            )
            .map(([key]) => snapshot(ref(key))),
        }),
      }),
    }),
    runTransaction: async (work) => {
      const writes = [];
      const result = await work({
        get: async (reference) => snapshot(reference),
        set: (reference, value) =>
          writes.push(() => records.set(reference.path, value)),
        delete: (reference) =>
          writes.push(() => records.delete(reference.path)),
      });
      writes.forEach((write) => write());
      return result;
    },
  };
  const sends = [];
  const auth = {
    getUser: async (uid) => ({ uid, emailVerified: true }),
    getUserByEmail: async (email) => ({ uid: 'B', email, emailVerified: true }),
    getUserByPhoneNumber: async (phoneNumber) => ({ uid: 'B', phoneNumber }),
  };
  const messaging = {
    send: async (message) => {
      sends.push(message);
    },
  };
  records.set(`invitations/${invitationId}`, after);
  records.set('pushDevices/device', {
    ownerId: 'B',
    enabled: true,
    token: 'FCM-device-token',
    platform: 'android',
    expiresAt: timestamp(now + 600000),
  });
  const input = {
    eventId: 'delivery-event',
    invitationId,
    before: null,
    after,
    db,
    auth,
    messaging,
    timestamp,
    now,
  };
  return { records, db, sends, input };
}

test('new invitation sends generic content and preserves the exact escaped document ID', async () => {
  const { input, sends } = fixture();
  await deliverInvitation(input);
  assert.equal(sends.length, 1);
  assert.deepEqual(sends[0].data, {
    kind: 'invitation',
    invitationId,
    recipientUid: 'B',
    tag: hash(invitationId),
  });
  for (const secret of [
    after.title,
    after.notes,
    after.location,
    after.organizer.name,
    after.organizer.email,
  ])
    assert.equal(JSON.stringify(sends).includes(secret), false);
  assert.equal(sends[0].android.notification.visibility, 'private');
});

test('RSVP and timestamp-only writes do not send; edits and cancellations do', () => {
  assert.equal(changeKind(after, { ...after, status: 'going' }), null);
  assert.equal(
    changeKind(after, { ...after, updatedAt: timestamp(now + 1) }),
    null,
  );
  assert.equal(changeKind(after, { ...after, title: 'Changed' }), 'updated');
  assert.equal(
    changeKind(after, { ...after, eventStatus: 'cancelled' }),
    'cancelled',
  );
  assert.equal(changeKind(null, { ...after, eventStatus: 'cancelled' }), null);
  assert.equal(changeKind(after, null), null);
  assert.throws(() => invitationMessage('token', 'id', 'B', 'unsupported'));
});

test('a completed trigger retry does not send twice', async () => {
  const { input, sends } = fixture();
  await deliverInvitation(input);
  await deliverInvitation(input);
  assert.equal(sends.length, 1);
});

test('out-of-order event versions and rebound device accounts are not sent', async () => {
  const { input, records, sends } = fixture();
  records.set(`invitations/${invitationId}`, {
    ...after,
    title: 'More recent',
    updatedAt: timestamp(now + 10),
  });
  await deliverInvitation(input);
  assert.equal(sends.length, 0);
  records.set(`invitations/${invitationId}`, after);
  records.set('pushDevices/device', {
    ...records.get('pushDevices/device'),
    ownerId: 'C',
  });
  await deliverInvitation(input);
  assert.equal(sends.length, 0);
});

test('unverified email recipients, disabled accounts, and unknown identities are excluded', async () => {
  const { input } = fixture();
  const emailInvitation = { recipientEmail: 'b@example.com' };
  assert.equal(
    await resolveRecipient(emailInvitation, {
      ...input.auth,
      getUserByEmail: async () => ({
        uid: 'B',
        email: 'b@example.com',
        emailVerified: false,
      }),
    }),
    null,
  );
  assert.equal(
    await resolveRecipient(after, {
      ...input.auth,
      getUser: async () => ({ uid: 'B', emailVerified: true, disabled: true }),
    }),
    null,
  );
  assert.equal(
    await resolveRecipient(after, {
      ...input.auth,
      getUser: async () => {
        throw Object.assign(new Error('missing'), {
          code: 'auth/user-not-found',
        });
      },
    }),
    null,
  );
  await assert.rejects(
    resolveRecipient(after, {
      ...input.auth,
      getUser: async () => {
        throw new Error('auth unavailable');
      },
    }),
    /auth unavailable/,
  );
  assert.equal(
    await resolveRecipient({ recipientPhone: '+15555550123' }, input.auth),
    'B',
  );
});

test('transient FCM failures remain retryable and invalid tokens are removed', async () => {
  const { input, records, sends } = fixture();
  let fail = true;
  input.messaging.send = async (message) => {
    if (fail) throw new Error('offline');
    sends.push(message);
  };
  await assert.rejects(deliverInvitation(input), /retry required/);
  fail = false;
  await deliverInvitation(input);
  assert.equal(sends.length, 1);
  assert.equal(
    records.get(`pushLimits/send-${hash('A')}-${Math.floor(now / 60000)}`)
      .count,
    2,
  );
  const invalid = fixture();
  invalid.input.messaging.send = async () => {
    throw Object.assign(new Error('expired'), {
      code: 'messaging/registration-token-not-registered',
    });
  };
  await deliverInvitation(invalid.input);
  assert.equal(invalid.records.has('pushDevices/device'), false);
  assert.equal(
    [...records.values()].some((value) => value.status === 'retry'),
    false,
  );
});

test('rate limits suppress alerts without deleting the invitation', async () => {
  const { input, records, sends } = fixture();
  records.set(`pushLimits/send-${hash('A')}-${Math.floor(now / 60000)}`, {
    count: 100,
  });
  const warnings = [];
  await deliverInvitation({
    ...input,
    warn: (message) => warnings.push(message),
  });
  assert.equal(sends.length, 0);
  assert.equal(warnings.length, 1);
  assert.equal(records.has(`invitations/${invitationId}`), true);
});

test('in-flight delivery leases cause retry, rather than acknowledging unfinished work', async () => {
  const { input, records, sends } = fixture();
  records.set(`pushDeliveries/${hash('delivery-event:device')}`, {
    status: 'sending',
    leaseUntil: timestamp(now + 1000),
  });
  await assert.rejects(deliverInvitation(input), /already being attempted/);
  await deliverInvitation({ ...input, now: now + 1001 });
  assert.equal(sends.length, 1);
});

test('registration rebinds one native token to one account and opt-out deletes it', async () => {
  const { db, records } = fixture();
  const token = 'native-token';
  await setDevice({ uid: 'A', token, enabled: true, db, timestamp, now });
  await setDevice({ uid: 'B', token, enabled: true, db, timestamp, now });
  assert.equal(records.get(`pushDevices/${hash(token)}`).ownerId, 'B');
  assert.equal(records.get(`pushDevices/${hash(token)}`).platform, 'android');
  await setDevice({ uid: 'B', token, enabled: false, db, timestamp, now });
  assert.equal(records.has(`pushDevices/${hash(token)}`), false);
});

test('registration rate limit is enforced at the exact boundary', async () => {
  const { db, records } = fixture();
  const path = `pushLimits/register-${hash('A')}-${Math.floor(now / 60000)}`;
  records.set(path, { count: 59 });
  await setDevice({
    uid: 'A',
    token: 'native-token',
    enabled: true,
    db,
    timestamp,
    now,
  });
  assert.equal(records.get(path).count, 60);
  await assert.rejects(
    setDevice({
      uid: 'A',
      token: 'another-token',
      enabled: true,
      db,
      timestamp,
      now,
    }),
    /rate limit/,
  );
  assert.equal(records.has(`pushDevices/${hash('another-token')}`), false);
});

test('callable rejects signed-out callers and malformed registrations before any database operation', async () => {
  await assert.rejects(
    setPushDevice.run({ data: { token: 'token', enabled: true } }),
    (error) => error.code === 'unauthenticated',
  );
  await assert.rejects(
    setPushDevice.run({
      auth: { uid: 'A' },
      data: { token: '../invalid', enabled: true },
    }),
    (error) => error.code === 'invalid-argument',
  );
});

test('expired registrations, unverified organizers and declined invitations do not receive pushes', async () => {
  const { input, sends, records } = fixture();
  records.set('pushDevices/device', {
    ...records.get('pushDevices/device'),
    expiresAt: timestamp(now - 1),
  });
  await deliverInvitation(input);
  assert.equal(sends.length, 0);
  const unverified = fixture();
  unverified.input.auth.getUser = async (uid) => ({
    uid,
    emailVerified: false,
  });
  await deliverInvitation(unverified.input);
  assert.equal(unverified.sends.length, 0);
  const declined = fixture();
  await deliverInvitation({
    ...declined.input,
    after: { ...after, status: 'not_interested' },
  });
  assert.equal(declined.sends.length, 0);
});
