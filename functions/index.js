import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { warn } from 'firebase-functions/logger';
import { deliverInvitation, PushRateLimitError, setDevice } from './push.js';

initializeApp();
const db = getFirestore();
const timestamp = (milliseconds) => Timestamp.fromMillis(milliseconds);

export const setPushDevice = onCall(
  {
    region: 'us-central1',
    maxInstances: 3,
    timeoutSeconds: 30,
  },
  async (request) => {
    if (!request.auth)
      throw new HttpsError('unauthenticated', 'Sign in to configure push.');
    const { token, enabled } = request.data ?? {};
    if (
      typeof token !== 'string' ||
      !/^[\x21-\x7e]{20,4096}$/.test(token) ||
      typeof enabled !== 'boolean'
    )
      throw new HttpsError(
        'invalid-argument',
        'A valid Android token and enabled flag are required.',
      );
    if (enabled) {
      const user = await getAuth().getUser(request.auth.uid);
      if (user.disabled || (!user.emailVerified && !user.phoneNumber))
        throw new HttpsError(
          'permission-denied',
          'Verify your account before enabling push.',
        );
    }
    try {
      await setDevice({ uid: request.auth.uid, token, enabled, db, timestamp });
    } catch (error) {
      if (error instanceof PushRateLimitError)
        throw new HttpsError('resource-exhausted', error.message);
      throw error;
    }
    return { enabled };
  },
);

export const invitationPush = onDocumentWritten(
  {
    document: 'invitations/{invitationId}',
    region: 'us-central1',
    retry: true,
    maxInstances: 3,
    timeoutSeconds: 120,
  },
  async (event) => {
    await deliverInvitation({
      eventId: event.id,
      invitationId: event.params.invitationId,
      before: event.data?.before.data(),
      after: event.data?.after.data(),
      db,
      auth: getAuth(),
      messaging: getMessaging(),
      timestamp,
      warn,
    });
  },
);
