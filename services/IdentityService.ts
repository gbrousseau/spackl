import { User } from 'firebase/auth';
import { deleteDoc, doc, getDocFromServer, setDoc } from 'firebase/firestore';
import { FIREBASE_FIRESTORE } from '@/firebaseConfig';

type Identity = Pick<User, 'uid' | 'email' | 'emailVerified'>;

export function emailDirectoryKey(email: string): string {
  return email.trim().toLowerCase().replace(/%/g, '%25').replace(/\//g, '%2F');
}

export class IdentityService {
  constructor(private readonly user: Identity) {}

  private ownReference() {
    if (!this.user.emailVerified || !this.user.email)
      throw new Error('Verify your email before using contact discovery.');
    return doc(FIREBASE_FIRESTORE, 'emailDirectory', emailDirectoryKey(this.user.email));
  }

  async isDiscoverable(): Promise<boolean> {
    const snapshot = await getDocFromServer(this.ownReference());
    return snapshot.exists() && snapshot.data().uid === this.user.uid;
  }

  async setDiscoverable(enabled: boolean): Promise<void> {
    const ref = this.ownReference();
    if (enabled) {
      if (!this.user.email) throw new Error('Your account needs an email address.');
      await setDoc(ref, {
        uid: this.user.uid,
        email: this.user.email.toLowerCase(),
      });
    } else {
      await deleteDoc(ref);
    }
  }

  async matchEmails(emails: string[]): Promise<Map<string, string>> {
    this.ownReference();
    const unique = [...new Set(emails.map((email) => email.trim().toLowerCase()).filter(Boolean))];
    const matches = new Map<string, string>();
    for (let offset = 0; offset < unique.length; offset += 10) {
      await Promise.all(unique.slice(offset, offset + 10).map(async (email) => {
        const snapshot = await getDocFromServer(
          doc(FIREBASE_FIRESTORE, 'emailDirectory', emailDirectoryKey(email)),
        );
        if (!snapshot.exists()) return;
        const data = snapshot.data();
        if (data.email !== email || typeof data.uid !== 'string' || !data.uid)
          throw new Error('Invalid contact discovery record.');
        if (data.uid !== this.user.uid) matches.set(email, data.uid);
      }));
    }
    return matches;
  }
}
