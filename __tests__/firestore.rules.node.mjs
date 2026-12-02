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
