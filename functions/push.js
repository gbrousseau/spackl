import { createHash } from 'node:crypto';

export const hash = (value) => createHash('sha256').update(value).digest('hex');
export const DEVICE_LIFETIME = 30 * 24 * 60 * 60 * 1000;
const missingUser = (error) => error?.code === 'auth/user-not-found';
const verified = (user) =>
  !user.disabled && (user.emailVerified || !!user.phoneNumber);
const fields = [
  'title',
  'startDate',
  'endDate',
  'location',
  'notes',
  'organizer',
  'eventStatus',
];
const identityFields = [
  'ownerId',
  'eventId',
  'recipientUid',
  'recipientEmail',
  'recipientPhone',
];
export class PushRateLimitError extends Error {}

export function changeKind(before, after) {
  if (!after || after.schemaVersion !== 2) return null;
  if (!before) return after.eventStatus === 'active' ? 'new' : null;
  if (
    !fields.some(
      (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
    )
  )
    return null;
  return after.eventStatus === 'cancelled' ? 'cancelled' : 'updated';
}

export async function resolveRecipient(invitation, auth) {
  let user;
  try {
    if (invitation.recipientUid)
      user = await auth.getUser(invitation.recipientUid);
    else if (invitation.recipientEmail)
      user = await auth.getUserByEmail(invitation.recipientEmail);
    else if (invitation.recipientPhone)
      user = await auth.getUserByPhoneNumber(invitation.recipientPhone);
    else return null;
  } catch (error) {
    if (missingUser(error)) return null;
    throw error;
  }
  if (!verified(user)) return null;
  if (invitation.recipientUid) return user.uid;
  if (invitation.recipientEmail)
    return user.emailVerified &&
      user.email?.toLowerCase() === invitation.recipientEmail.toLowerCase()
      ? user.uid
      : null;
  return user.phoneNumber === invitation.recipientPhone ? user.uid : null;
}

export function invitationMessage(token, invitationId, recipientUid, kind) {
  const body = {
    new: 'You have a new invitation. Open Spackl to view it.',
    updated:
      'An invitation has changed. Open Spackl for the latest information.',
    cancelled:
      'An invitation was cancelled. Open Spackl for the latest information.',
  }[kind];
  if (!body) throw new Error('Unsupported invitation notification.');
  return {
    token,
    notification: { title: 'Spackl', body },
    data: {
      kind: 'invitation',
      invitationId,
      recipientUid,
      tag: hash(invitationId),
    },
    android: {
      priority: 'normal',
      ttl: 60 * 60 * 1000,
      collapseKey: 'spackl-invitations',
      notification: {
        channelId: 'invitations',
        tag: hash(invitationId),
        visibility: 'private',
      },
    },
  };
}

export async function setDevice({
  uid,
  token,
  enabled,
  db,
  timestamp,
  now = Date.now(),
}) {
  const ref = db.doc(`pushDevices/${hash(token)}`);
  const limit = db.doc(
    `pushLimits/register-${hash(uid)}-${Math.floor(now / 60000)}`,
  );
  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(limit);
    const count = snapshot.data()?.count ?? 0;
    if (count >= 60)
      throw new PushRateLimitError(
        'Push registration rate limit exceeded. Try again in a minute.',
      );
    transaction.set(limit, {
      count: count + 1,
      expiresAt: timestamp(now + DEVICE_LIFETIME),
    });
    // A native FCM token is a secret capability for this installation, not an account identifier.
    // Rebinding or disabling it removes a previous account's delivery destination atomically.
    if (!enabled) transaction.delete(ref);
    else
      transaction.set(ref, {
        ownerId: uid,
        token,
        platform: 'android',
        enabled: true,
        updatedAt: timestamp(now),
        expiresAt: timestamp(now + DEVICE_LIFETIME),
      });
  });
}

export async function deliverInvitation({
  eventId,
  invitationId,
  before,
  after,
  db,
  auth,
  messaging,
  timestamp,
  now = Date.now(),
  warn = () => {},
}) {
  const kind = changeKind(before, after);
  if (!kind || after.status === 'not_interested') return;
  const owner = await auth.getUser(after.ownerId).catch((error) => {
    if (missingUser(error)) return null;
    throw error;
  });
  if (!owner || !verified(owner)) return;
  const recipientUid = await resolveRecipient(after, auth);
  if (!recipientUid || recipientUid === after.ownerId) return;
  const devices = await db
    .collection('pushDevices')
    .where('ownerId', '==', recipientUid)
    .get();
  for (const device of devices.docs) {
    const deliveryRef = db.doc(
      `pushDeliveries/${hash(`${eventId}:${device.id}`)}`,
    );
    const invitationRef = db.doc(`invitations/${invitationId}`);
    const senderLimit = db.doc(
      `pushLimits/send-${hash(after.ownerId)}-${Math.floor(now / 60000)}`,
    );
    const recipientLimit = db.doc(
      `pushLimits/receive-${hash(recipientUid)}-${Math.floor(now / 60000)}`,
    );
    const claimed = await db.runTransaction(async (transaction) => {
      const [registration, live, delivery, sender, recipient] =
        await Promise.all([
          transaction.get(device.ref),
          transaction.get(invitationRef),
          transaction.get(deliveryRef),
          transaction.get(senderLimit),
          transaction.get(recipientLimit),
        ]);
      const current = registration.data();
      const invitation = live.data();
      if (
        !current ||
        current.ownerId !== recipientUid ||
        current.platform !== 'android' ||
        current.enabled !== true ||
        current.expiresAt.toMillis() <= now ||
        !invitation ||
        invitation.status === 'not_interested' ||
        identityFields.some((key) => invitation[key] !== after[key]) ||
        JSON.stringify(invitation.updatedAt) !==
          JSON.stringify(after.updatedAt) ||
        fields.some(
          (key) =>
            JSON.stringify(invitation[key]) !== JSON.stringify(after[key]),
        )
      )
        return null;
      const previous = delivery.data();
      if (previous?.status === 'sent' || previous?.status === 'suppressed')
        return null;
      if (
        previous?.status === 'sending' &&
        previous.leaseUntil.toMillis() > now
      )
        throw new Error(
          'Push delivery is already being attempted; retry after its lease expires.',
        );
      if (
        (sender.data()?.count ?? 0) >= 100 ||
        (recipient.data()?.count ?? 0) >= 30
      ) {
        transaction.set(deliveryRef, {
          status: 'suppressed',
          expiresAt: timestamp(now + DEVICE_LIFETIME),
        });
        warn('Invitation push rate limit reached.');
        return null;
      }
      transaction.set(senderLimit, {
        count: (sender.data()?.count ?? 0) + 1,
        expiresAt: timestamp(now + DEVICE_LIFETIME),
      });
      transaction.set(recipientLimit, {
        count: (recipient.data()?.count ?? 0) + 1,
        expiresAt: timestamp(now + DEVICE_LIFETIME),
      });
      transaction.set(deliveryRef, {
        status: 'sending',
        leaseUntil: timestamp(now + 180000),
        expiresAt: timestamp(now + DEVICE_LIFETIME),
      });
      return current.token;
    });
    if (!claimed) continue;
    try {
      await messaging.send(
        invitationMessage(claimed, invitationId, recipientUid, kind),
      );
    } catch (error) {
      if (
        [
          'messaging/registration-token-not-registered',
          'messaging/invalid-registration-token',
        ].includes(error?.code)
      ) {
        await db.runTransaction(async (transaction) => {
          const current = await transaction.get(device.ref);
          if (
            current.data()?.ownerId === recipientUid &&
            current.data()?.token === claimed
          )
            transaction.delete(device.ref);
          transaction.set(deliveryRef, {
            status: 'suppressed',
            expiresAt: timestamp(now + DEVICE_LIFETIME),
          });
        });
        warn('An invalid push registration was removed.');
        continue;
      }
      await deliveryRef.set({
        status: 'retry',
        expiresAt: timestamp(now + DEVICE_LIFETIME),
      });
      throw new Error('FCM delivery failed; retry required.');
    }
    await deliveryRef.set({
      status: 'sent',
      expiresAt: timestamp(now + DEVICE_LIFETIME),
    });
  }
}
