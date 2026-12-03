import { before, beforeEach, after, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import assert from 'node:assert/strict';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  writeBatch,
  runTransaction,
  Timestamp,
  serverTimestamp,
} from 'firebase/firestore';

let environment;
const time = Timestamp.fromDate(new Date('2026-01-01T10:00:00Z'));
const event = {
  schemaVersion: 2,
  revision: 1,
  ownerId: 'owner',
  title: 'Private event',
  startDate: time,
  endDate: Timestamp.fromDate(new Date('2026-01-01T11:00:00Z')),
  location: 'Private place',
  notes: 'Private notes',
  attendees: [{ email: 'guest@example.com' }],
  organizer: { name: 'Host', email: 'host@example.com' },
  status: 'active',
  createdAt: time,
  updatedAt: time,
};
const invitation = {
  schemaVersion: 2,
  ownerId: 'owner',
  eventId: 'event',
  recipientUid: null,
  recipientEmail: 'guest@example.com',
  recipientPhone: null,
  title: event.title,
  startDate: event.startDate,
  endDate: event.endDate,
  location: event.location,
  notes: event.notes,
  organizer: event.organizer,
  eventStatus: 'active',
  status: 'pending',
  createdAt: time,
  updatedAt: time,
  responseUpdatedAt: null,
};
const eventPath = 'users/owner/events/event';
const invitationPath = 'invitations/event_email%3Aguest%40example.com';
const database = (uid, claims = {}) =>
  environment.authenticatedContext(uid, claims).firestore();
const guest = () =>
  database('guest', { email: 'guest@example.com', email_verified: true });

before(async () => {
  environment = await initializeTestEnvironment({
    projectId: 'demo-spackl',
    firestore: {
      rules: await readFile(
        new URL('../firestore.rules', import.meta.url),
        'utf8',
      ),
    },
  });
});
beforeEach(async () => {
  await environment.clearFirestore();
});
after(async () => {
  if (environment) await environment.cleanup();
});

async function seed(extraInvitations = {}) {
  await environment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, eventPath), event);
    await setDoc(doc(db, invitationPath), invitation);
    for (const [id, data] of Object.entries(extraInvitations)) {
      await setDoc(doc(db, 'invitations', id), { ...invitation, ...data });
    }

  });
}

test('push tokens, delivery receipts and rate counters are server-only', async () => {
  for (const path of ['pushDevices/secret', 'pushDeliveries/receipt', 'pushLimits/limit']) {
    await environment.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), path), { ownerId: 'guest', token: 'private' });
    });
    for (const db of [guest(), database('owner'), environment.unauthenticatedContext().firestore()]) {
      await assertFails(getDoc(doc(db, path)));
      await assertFails(setDoc(doc(db, path), { ownerId: 'guest', enabled: true }));
      await assertFails(deleteDoc(doc(db, path)));
    }
  }
});

test('private schedules are owner-only and must be published atomically', async () => {
  const owner = database('owner', { email: 'owner@example.com', email_verified: true });
  const recipient = guest();
  const schedule = doc(owner, 'users/owner/privateAvailability/schedule');
  const header = doc(owner, 'availability/owner');
  const publishedBlock = doc(owner, 'availability/owner/blocks/busy-0');
  await setDoc(doc(owner, 'sharingGrants/owner_guest'), { ownerId: 'owner', recipientUid: 'guest' });
  await assertFails(setDoc(schedule, { revision: 1, blocks: [{ label: 'Private commute' }] }));
  const start = Timestamp.fromMillis(Date.now() - 60000);
  const end = Timestamp.fromMillis(Date.now() + 3600000);
  const batch = writeBatch(owner);
  batch.set(schedule, { revision: 1, blocks: [{ label: 'Private commute' }] });
  batch.set(header, {
    windowStart: start, windowEnd: end, publishedAt: serverTimestamp(),
    scheduleRevision: 1, previousPublishedAt: null,
  });
  batch.set(publishedBlock, { startDate: start, endDate: end, publishedAt: serverTimestamp() });
  await assertSucceeds(batch.commit());

  assert.equal((await assertSucceeds(getDoc(schedule))).data().blocks[0].label, 'Private commute');
  await assertFails(getDoc(doc(recipient, 'users/owner/privateAvailability/schedule')));
  const visible = (await assertSucceeds(getDoc(doc(recipient, 'availability/owner/blocks/busy-0')))).data();
  assert.deepEqual(Object.keys(visible).sort(), ['endDate', 'publishedAt', 'startDate']);
  await assertFails(setDoc(schedule, { revision: 2, blocks: [] }));
  await assertFails(deleteDoc(schedule));
  await assertFails(setDoc(doc(recipient, 'users/owner/privateAvailability/schedule'), { revision: 2, blocks: [] }));
});

test('legacy, stale, and concurrent publications cannot overwrite a private schedule', async () => {
  const owner = database('owner', { email: 'owner@example.com', email_verified: true });
  const schedule = doc(owner, 'users/owner/privateAvailability/schedule');
  const header = doc(owner, 'availability/owner');
  const start = Timestamp.fromMillis(Date.now() - 60000);
  const end = Timestamp.fromMillis(Date.now() + 3600000);
  const create = writeBatch(owner);
  create.set(schedule, { revision: 1, blocks: [] });
  create.set(header, { windowStart: start, windowEnd: end, publishedAt: serverTimestamp(), scheduleRevision: 1, previousPublishedAt: null });
  await assertSucceeds(create.commit());
  const previous = (await getDoc(header)).data().publishedAt;

  await assertFails(setDoc(header, { windowStart: start, windowEnd: end, publishedAt: serverTimestamp() }));
  await assertFails(setDoc(header, { windowStart: start, windowEnd: end, publishedAt: serverTimestamp(), scheduleRevision: 0, previousPublishedAt: previous }));
  await assertSucceeds(setDoc(header, { windowStart: start, windowEnd: end, publishedAt: serverTimestamp(), scheduleRevision: 1, previousPublishedAt: previous }));
  await assertFails(setDoc(header, { windowStart: start, windowEnd: end, publishedAt: serverTimestamp(), scheduleRevision: 1, previousPublishedAt: previous }));
  const current = (await getDoc(header)).data().publishedAt;
  const change = writeBatch(owner);
  change.set(schedule, { revision: 2, blocks: [{ label: 'New block' }] });
  change.set(header, { windowStart: start, windowEnd: end, publishedAt: serverTimestamp(), scheduleRevision: 2, previousPublishedAt: current });
  await assertSucceeds(change.commit());
  const staleChange = writeBatch(owner);
  staleChange.set(schedule, { revision: 2, blocks: [] });
  staleChange.set(header, { windowStart: start, windowEnd: end, publishedAt: serverTimestamp(), scheduleRevision: 2, previousPublishedAt: current });
  await assertFails(staleChange.commit());
  assert.equal((await getDoc(schedule)).data().blocks[0].label, 'New block');
});

test('rules permit a private schedule publication at the 450-write bound', async () => {
  const owner = database('owner', { email: 'owner@example.com', email_verified: true });
  const start = Timestamp.fromMillis(Date.now() - 60000);
  const end = Timestamp.fromMillis(Date.now() + 3600000);
  const batch = writeBatch(owner);
  batch.set(doc(owner, 'users/owner/privateAvailability/schedule'), { revision: 1, blocks: [] });
  batch.set(doc(owner, 'users/owner/sharing/settings'), { calendarIds: [] });
  batch.set(doc(owner, 'availability/owner'), {
    windowStart: start, windowEnd: end, publishedAt: serverTimestamp(),
    scheduleRevision: 1, previousPublishedAt: null,
  });
  for (let index = 0; index < 447; index++) {
    batch.set(doc(owner, `availability/owner/blocks/busy-${index}`), {
      startDate: start, endDate: end, publishedAt: serverTimestamp(),
    });
  }
  await assertSucceeds(batch.commit());
});

test('email discovery is opt-in, exact-get only, and bound to verified ownership', async () => {
  const db = guest();
  const ref = doc(db, 'emailDirectory', 'guest@example.com');
  assert.equal((await assertSucceeds(getDoc(ref))).exists(), false);
  await assertFails(setDoc(doc(database('guest', { email: 'guest@example.com' }), 'emailDirectory', 'guest@example.com'), {
    uid: 'guest', email: 'guest@example.com',
  }));
  await assertSucceeds(setDoc(ref, { uid: 'guest', email: 'guest@example.com' }));
  const other = database('other', { email: 'other@example.com', email_verified: true });
  await assertSucceeds(getDoc(doc(other, 'emailDirectory', 'guest@example.com')));
  await assertFails(getDocs(collection(other, 'emailDirectory')));
  await assertFails(getDocs(query(collection(other, 'emailDirectory'), where('email', '==', 'guest@example.com'))));
  await assertFails(getDoc(doc(database('unverified'), 'emailDirectory', 'guest@example.com')));
  await assertFails(getDoc(doc(environment.unauthenticatedContext().firestore(), 'emailDirectory', 'guest@example.com')));
  await assertFails(setDoc(doc(other, 'emailDirectory', 'guest@example.com'), { uid: 'other', email: 'guest@example.com' }));
  await assertFails(setDoc(ref, { uid: 'someone-else', email: 'guest@example.com' }));
  await assertFails(setDoc(ref, { uid: 'guest', email: 'guest@example.com', displayName: 'Private profile' }));
  await assertFails(deleteDoc(doc(other, 'emailDirectory', 'guest@example.com')));
  await assertSucceeds(deleteDoc(ref));
  assert.equal((await getDoc(doc(other, 'emailDirectory', 'guest@example.com'))).exists(), false);
});

test('directory keys escape percent and slash without aliasing different emails', async () => {
  const email = 'test%/name@example.com';
  const db = database('encoded', { email, email_verified: true });
  await assertSucceeds(setDoc(doc(db, 'emailDirectory', 'test%25%2Fname@example.com'), { uid: 'encoded', email }));
  await assertFails(setDoc(doc(db, 'emailDirectory', 'test%2Fname@example.com'), { uid: 'encoded', email }));
});

test('busy/free publication exposes only intervals to explicitly authorized recipients and revocation removes access', async () => {
  const owner = database('owner', { email: 'owner@example.com', email_verified: true });
  const recipient = guest();
  const outsider = database('outsider', { email: 'other@example.com', email_verified: true });
  const now = Timestamp.now();
  const windowStart = Timestamp.fromMillis(now.toMillis() - 3600000);
  const windowEnd = Timestamp.fromMillis(now.toMillis() + 90 * 86400000);
  const header = { windowStart, windowEnd, publishedAt: now };
  const block = { startDate: now, endDate: Timestamp.fromMillis(now.toMillis() + 3600000), publishedAt: now };
  const batch = writeBatch(owner);
  batch.set(doc(owner, 'availability/owner'), header);
  batch.set(doc(owner, 'availability/owner/blocks/busy-0'), block);
  await assertSucceeds(batch.commit());
  await assertFails(getDoc(doc(recipient, 'availability/owner')));
  await assertFails(getDocs(collection(recipient, 'availability/owner/blocks')));
  await assertSucceeds(setDoc(doc(owner, 'sharingGrants/owner_guest'), { ownerId: 'owner', recipientUid: 'guest' }));
  await assertSucceeds(getDoc(doc(recipient, 'availability/owner')));
  const blocks = await assertSucceeds(getDocs(collection(recipient, 'availability/owner/blocks')));
  assert.deepEqual(Object.keys(blocks.docs[0].data()).sort(), ['endDate', 'publishedAt', 'startDate']);
  await assertFails(getDoc(doc(outsider, 'availability/owner')));
  await assertFails(getDocs(collection(recipient, 'availability')));
  await assertFails(getDoc(doc(recipient, eventPath)));
  await assertFails(setDoc(doc(recipient, 'availability/owner/blocks/busy-0'), block));
  await assertFails(setDoc(doc(owner, 'availability/owner/blocks/leak'), { ...block, title: 'Private title' }));
  await assertFails(setDoc(doc(owner, 'availability/owner/blocks/native'), { ...block, localEventId: 'native-123' }));
  await assertFails(setDoc(doc(owner, 'availability/owner'), { ...header, notes: 'Private notes' }));
  await assertFails(deleteDoc(doc(recipient, 'sharingGrants/owner_guest')));
  await assertSucceeds(deleteDoc(doc(owner, 'sharingGrants/owner_guest')));
  await assertFails(getDoc(doc(recipient, 'availability/owner')));
  await assertFails(getDocs(collection(recipient, 'availability/owner/blocks')));
});

test('sharing grants cannot be forged, redirected, or used through ambiguous ID collisions', async () => {
  const owner = database('owner', { email: 'owner@example.com', email_verified: true });
  await assertFails(setDoc(doc(guest(), 'sharingGrants/owner_guest'), { ownerId: 'owner', recipientUid: 'guest' }));
  await assertFails(setDoc(doc(owner, 'sharingGrants/wrong'), { ownerId: 'owner', recipientUid: 'guest' }));
  await assertFails(setDoc(doc(database('owner'), 'sharingGrants/owner_guest'), { ownerId: 'owner', recipientUid: 'guest' }));
  await assertSucceeds(setDoc(doc(owner, 'sharingGrants/owner_guest'), { ownerId: 'owner', recipientUid: 'guest' }));
  await assertSucceeds(getDocs(query(collection(owner, 'sharingGrants'), where('ownerId', '==', 'owner'))));
  await assertSucceeds(getDocs(query(collection(guest(), 'sharingGrants'), where('recipientUid', '==', 'guest'))));
  await assertFails(getDocs(collection(guest(), 'sharingGrants')));
  const collisionOwner = database('a', { email: 'a@example.com', email_verified: true });
  await assertSucceeds(setDoc(doc(collisionOwner, 'sharingGrants/a_b_c'), { ownerId: 'a', recipientUid: 'b_c' }));
  await environment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), 'availability/a_b'), {
      windowStart: time, windowEnd: Timestamp.fromMillis(time.toMillis() + 86400000), publishedAt: time,
    });
  });
  await assertFails(getDoc(doc(database('c', { email: 'c@example.com', email_verified: true }), 'availability/a_b')));
});

test('a 450-write publication is atomic and out-of-window or mismatched busy blocks are rejected', async () => {
  const owner = database('owner', { email: 'owner@example.com', email_verified: true });
  const now = Timestamp.now();
  const metadata = {
    windowStart: now,
    windowEnd: Timestamp.fromMillis(now.toMillis() + 90 * 86400000),
    publishedAt: serverTimestamp(),
  };
  await environment.withSecurityRulesDisabled(async (context) => {
    const batch = writeBatch(context.firestore());
    for (let index = 0; index < 225; index++) {
      batch.set(doc(context.firestore(), `availability/owner/blocks/old-${index}`), {
        startDate: now, endDate: Timestamp.fromMillis(now.toMillis() + 60000), publishedAt: now,
      });
    }
    await batch.commit();
  });
  const batch = writeBatch(owner);
  for (let index = 0; index < 225; index++)
    batch.delete(doc(owner, `availability/owner/blocks/old-${index}`));
  batch.set(doc(owner, 'availability/owner'), metadata);
  batch.set(doc(owner, 'users/owner/sharing/settings'), { calendarIds: ['native-private-calendar'] });
  for (let index = 0; index < 223; index++) {
    batch.set(doc(owner, `availability/owner/blocks/busy-${index}`), {
      startDate: Timestamp.fromMillis(now.toMillis() + index * 120000),
      endDate: Timestamp.fromMillis(now.toMillis() + index * 120000 + 60000),
      publishedAt: serverTimestamp(),
    });
  }
  await assertSucceeds(batch.commit());
  assert.equal((await getDocs(collection(owner, 'availability/owner/blocks'))).size, 223);
  await assertFails(setDoc(doc(owner, 'availability/owner/blocks/invalid'), {
    startDate: now, endDate: metadata.windowEnd, publishedAt: time,
  }));
  await assertFails(setDoc(doc(owner, 'availability/owner/blocks/invalid'), {
    startDate: now, endDate: Timestamp.fromMillis(metadata.windowEnd.toMillis() + 60000), publishedAt: now,
  }));
  await assertFails(getDoc(doc(guest(), 'users/owner/sharing/settings')));
});

test('an organizer can atomically create an individual event and invitation; legacy arrays and native IDs are rejected', async () => {
  const db = database('owner');
  await assertSucceeds(
    runTransaction(db, async (transaction) => {
      await transaction.get(doc(db, eventPath));
      await transaction.get(doc(db, invitationPath));
      transaction.set(doc(db, eventPath), event);
      transaction.set(doc(db, invitationPath), invitation);
    }),
  );
  assert.equal((await getDoc(doc(db, eventPath))).data().title, event.title);
  await assertFails(setDoc(doc(db, 'events/owner'), { events: [event] }));
  await assertFails(
    setDoc(doc(db, 'users/owner/events/bad'), {
      ...event,
      localCalendarId: 'phone-calendar',
    }),
  );
  await assertFails(
    setDoc(doc(db, 'invitations/legacy'), { invitations: [invitation] }),
  );
});

test('the 100-recipient limit fits one authorized atomic event write', async () => {
  const db = database('owner');
  const batch = writeBatch(db);
  const attendees = Array.from({ length: 100 }, (_, index) => ({
    email: `guest${index}@example.com`,
  }));
  batch.set(doc(db, eventPath), { ...event, attendees });
  attendees.forEach((attendee, index) => {
    batch.set(doc(db, 'invitations', `event_${index}`), {
      ...invitation,
      recipientEmail: attendee.email,
    });
  });
  await assertSucceeds(batch.commit());
  await assertFails(
    setDoc(doc(db, 'users/owner/events/too-many'), {
      ...event,
      attendees: [...attendees, attendees[0]],
    }),
  );
});

test('unrelated users and signed-out clients cannot read or list private events or existing invitations', async () => {
  await seed();
  for (const db of [
    database('stranger'),
    environment.unauthenticatedContext().firestore(),
  ]) {
    await assertFails(getDoc(doc(db, eventPath)));
    await assertFails(getDocs(collection(db, 'users/owner/events')));
    await assertFails(getDoc(doc(db, invitationPath)));
    await assertFails(getDocs(collection(db, 'invitations')));
    await assertFails(
      updateDoc(doc(db, invitationPath), {
        status: 'going',
        responseUpdatedAt: time,
      }),
    );
  }
});

test('verified recipients can query their invitations, but unverified addresses cannot claim them or read the owner calendar', async () => {
  await seed();
  const verified = guest();
  const received = await assertSucceeds(
    getDocs(
      query(
        collection(verified, 'invitations'),
        where('recipientEmail', '==', 'guest@example.com'),
      ),
    ),
  );
  assert.equal(received.size, 1);
  await assertSucceeds(
    getDocs(
      query(
        collection(verified, 'invitations'),
        where('recipientUid', '==', 'guest'),
      ),
    ),
  );
  await assertFails(getDoc(doc(verified, eventPath)));
  const unverified = database('guest', {
    email: 'guest@example.com',
    email_verified: false,
  });
  await assertFails(getDoc(doc(unverified, invitationPath)));
  await assertFails(
    getDocs(
      query(
        collection(unverified, 'invitations'),
        where('recipientEmail', '==', 'guest@example.com'),
      ),
    ),
  );
});

test('phone and UID delivery use authenticated identities, not arbitrary supplied phone numbers', async () => {
  await seed({
    phone: { recipientEmail: null, recipientPhone: '+15555550123' },
    uid: { recipientEmail: null, recipientUid: 'guest' },
  });
  await assertSucceeds(getDoc(doc(database('guest'), 'invitations/uid')));
  const phone = database('phone-user', { phone_number: '+15555550123' });
  await assertSucceeds(getDoc(doc(phone, 'invitations/phone')));
  const received = await assertSucceeds(
    getDocs(
      query(
        collection(phone, 'invitations'),
        where('recipientPhone', '==', '+15555550123'),
      ),
    ),
  );
  assert.equal(received.size, 1);
  await assertFails(
    getDoc(
      doc(
        database('stranger', { phone_number: '+15555550999' }),
        'invitations/phone',
      ),
    ),
  );
});

test('a recipient can change only their response; the organizer cannot overwrite RSVP or redirect an invitation', async () => {
  await seed();
  const guestRef = doc(guest(), invitationPath);
  await assertSucceeds(
    updateDoc(guestRef, { status: 'going', responseUpdatedAt: time }),
  );
  await assertFails(updateDoc(guestRef, { title: 'Tampered' }));
  await assertFails(updateDoc(guestRef, { ownerId: 'guest' }));
  await assertFails(
    updateDoc(guestRef, { recipientUid: 'stranger', recipientEmail: null }),
  );
  await assertFails(updateDoc(guestRef, { status: 'invalid' }));
  const ownerRef = doc(database('owner'), invitationPath);
  await assertFails(updateDoc(ownerRef, { status: 'not_interested' }));
  await assertFails(
    updateDoc(ownerRef, { recipientEmail: 'different@example.com' }),
  );
  await assertFails(deleteDoc(ownerRef));
});

test('organizer edits preserve the response and cancellations remain as non-revivable tombstones', async () => {
  await seed();
  await updateDoc(doc(guest(), invitationPath), {
    status: 'going',
    responseUpdatedAt: time,
  });
  const db = database('owner');
  const batch = writeBatch(db);
  batch.update(doc(db, eventPath), {
    title: 'Rescheduled',
    revision: 2,
    status: 'cancelled',
  });
  batch.update(doc(db, invitationPath), {
    title: 'Rescheduled',
    eventStatus: 'cancelled',
  });
  await assertSucceeds(batch.commit());
  assert.equal(
    (await getDoc(doc(guest(), invitationPath))).data().status,
    'going',
  );
  await assertFails(
    updateDoc(doc(guest(), invitationPath), {
      status: 'interested',
      responseUpdatedAt: time,
    }),
  );
  await assertFails(
    updateDoc(doc(db, eventPath), { status: 'active', revision: 3 }),
  );
  await assertFails(deleteDoc(doc(db, eventPath)));
});

test('event revisions and ownership cannot be replaced or reset', async () => {
  await seed();
  const ref = doc(database('owner'), eventPath);
  await assertFails(updateDoc(ref, { title: 'Stale change' }));
  await assertFails(updateDoc(ref, { ownerId: 'stranger', revision: 2 }));
  await assertSucceeds(updateDoc(ref, { title: 'Updated', revision: 2 }));
});

test('removing an invitee cancels their snapshot without exposing the newly edited event details', async () => {
  await seed();
  const db = database('owner');
  const batch = writeBatch(db);
  batch.update(doc(db, eventPath), {
    revision: 2,
    attendees: [],
    title: 'New private title',
    notes: 'New private notes',
  });
  batch.update(doc(db, invitationPath), {
    eventStatus: 'cancelled',
    updatedAt: time,
  });
  await assertSucceeds(batch.commit());
  const received = (await getDoc(doc(guest(), invitationPath))).data();
  assert.equal(received.eventStatus, 'cancelled');
  assert.equal(received.title, event.title);
  assert.equal(received.notes, event.notes);
});

test('native mappings are stored separately per installation and are private to the account', async () => {
  const db = database('owner');
  const mapping = {
    eventId: 'event',
    eventOwnerId: 'owner',
    localEventId: 'native-a',
    localCalendarId: 'calendar-a',
    updatedAt: time,
  };
  const pathA = 'users/owner/devices/install-a/eventMappings/event';
  const pathB = 'users/owner/devices/install-b/eventMappings/event';
  await assertSucceeds(setDoc(doc(db, pathA), mapping));
  await assertSucceeds(
    setDoc(doc(db, pathB), { ...mapping, localEventId: 'native-b' }),
  );
  assert.equal((await getDoc(doc(db, pathA))).data().localEventId, 'native-a');
  assert.equal((await getDoc(doc(db, pathB))).data().localEventId, 'native-b');
  await assertFails(getDoc(doc(database('stranger'), pathA)));
  await assertFails(setDoc(doc(database('stranger'), pathA), mapping));
});

test('groups retain private member snapshots; old sharing collections have no authorization', async () => {
  const db = database('owner');
  const path = 'users/owner/groups/friends';
  const members = [
    { id: 'device-contact', name: 'Friend', email: 'friend@example.com' },
  ];
  await assertSucceeds(
    setDoc(doc(db, path), {
      schemaVersion: 2,
      ownerId: 'owner',
      name: 'Friends',
      description: '',
      members,
      createdAt: time,
      updatedAt: time,
    }),
  );
  assert.deepEqual((await getDoc(doc(db, path))).data().members, members);
  await assertFails(getDoc(doc(database('stranger'), path)));
  await assertFails(setDoc(doc(db, 'groups/legacy'), { members }));
  await assertFails(getDoc(doc(db, 'sharedCalendars/15555550123')));
  await assertFails(
    setDoc(doc(db, 'sharedCalendars/15555550123'), {
      owner: { events: [event] },
    }),
  );
  await assertFails(
    setDoc(doc(db, 'users/owner/shared_contacts/legacy'), {
      permission: 'full',
    }),
  );
});
