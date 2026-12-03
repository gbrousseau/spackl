import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Contact } from '@/context/ContactsContext';

interface SavedContactMatches {
  schemaVersion: 1;
  checkedEmails: string[];
  matches: [string, string][];
}

function normalizeEmails(emails: string[]): string[] {
  return [
    ...new Set(
      emails.map((email) => email.trim().toLowerCase()).filter(Boolean),
    ),
  ];
}

function contactEmails(contact: Contact): string[] {
  return normalizeEmails(
    contact.emails ?? (contact.email ? [contact.email] : []),
  );
}

export function restoreContactMatches(
  contacts: Contact[],
  saved: SavedContactMatches,
) {
  const checked = new Set(saved.checkedEmails);
  const matches = new Map(saved.matches);
  let matchesChecked = true;
  const restored = contacts.map(
    ({ userId: _userId, ambiguousMatch: _ambiguous, ...contact }) => {
      const emails = contactEmails(contact);
      if (emails.some((email) => !checked.has(email))) {
        matchesChecked = false;
        return contact;
      }
      const ids = new Set(
        emails
          .map((email) => matches.get(email))
          .filter((id): id is string => !!id),
      );
      // A changed or multi-account email set must not bind to an arbitrary account.
      return ids.size === 1
        ? { ...contact, userId: [...ids][0] }
        : ids.size > 1
          ? { ...contact, ambiguousMatch: true }
          : contact;
    },
  );
  return { contacts: restored, matchesChecked };
}

export class ContactMatchCacheService {
  constructor(private readonly userId: string) {
    if (!userId) throw new Error('Sign in before saving Spackl contacts.');
  }

  private key() {
    return `spackl_contact_matches_${encodeURIComponent(this.userId)}`;
  }

  private validate(value: unknown): SavedContactMatches {
    const invalid = () =>
      new Error(
        'Saved Spackl contact matches are invalid. Use Find Spackl contacts again.',
      );
    if (
      !value ||
      typeof value !== 'object' ||
      !('schemaVersion' in value) ||
      value.schemaVersion !== 1 ||
      !('checkedEmails' in value) ||
      !Array.isArray(value.checkedEmails) ||
      !('matches' in value) ||
      !Array.isArray(value.matches)
    )
      throw invalid();
    const checkedEmails = value.checkedEmails;
    if (
      !checkedEmails.every(
        (email): email is string =>
          typeof email === 'string' &&
          !!email &&
          email === email.trim().toLowerCase(),
      )
    )
      throw invalid();
    const checked = new Set(checkedEmails);
    if (checked.size !== checkedEmails.length) throw invalid();
    const seen = new Set<string>();
    const matches = value.matches.map((entry): [string, string] => {
      if (
        !Array.isArray(entry) ||
        entry.length !== 2 ||
        typeof entry[0] !== 'string' ||
        !checked.has(entry[0]) ||
        seen.has(entry[0]) ||
        typeof entry[1] !== 'string' ||
        !entry[1] ||
        entry[1] === this.userId
      )
        throw invalid();
      seen.add(entry[0]);
      return [entry[0], entry[1]];
    });
    return { schemaVersion: 1, checkedEmails, matches };
  }

  async load(): Promise<SavedContactMatches | null> {
    const stored = await AsyncStorage.getItem(this.key());
    if (stored === null) return null;
    let value: unknown;
    try {
      value = JSON.parse(stored);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      throw new Error(
        'Saved Spackl contact matches are invalid. Use Find Spackl contacts again.',
      );
    }
    return this.validate(value);
  }

  async save(
    emails: string[],
    matches: Map<string, string>,
  ): Promise<SavedContactMatches> {
    const saved = this.validate({
      schemaVersion: 1,
      checkedEmails: normalizeEmails(emails),
      matches: [...matches],
    });
    await AsyncStorage.setItem(this.key(), JSON.stringify(saved));
    return saved;
  }
}
