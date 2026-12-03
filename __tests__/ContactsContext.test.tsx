import React from 'react';
import { Text, Platform } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';
import * as Contacts from 'expo-contacts/legacy';
import { useAuth } from '@/context/AuthContext';
import { ContactsProvider, useContacts } from '@/context/ContactsContext';
import { IdentityService } from '@/services/IdentityService';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('@/services/IdentityService');
jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('expo-contacts/legacy', () => ({
  ContactTypes: { Person: 'person' },
  PermissionStatus: { DENIED: 'denied', GRANTED: 'granted' },
  Fields: {
    Name: 'name',
    PhoneNumbers: 'phoneNumbers',
    Emails: 'emails',
    Image: 'image',
  },
  requestPermissionsAsync: jest.fn(),
  getContactsAsync: jest.fn(),
}));

let contacts: ReturnType<typeof useContacts>;
const denied: Contacts.ContactsPermissionResponse = {
  status: Contacts.PermissionStatus.DENIED,
  granted: false,
  canAskAgain: true,
  expires: 'never',
};
const granted: Contacts.ContactsPermissionResponse = {
  status: Contacts.PermissionStatus.GRANTED,
  granted: true,
  canAskAgain: true,
  expires: 'never',
};
function Consumer() {
  contacts = useContacts();
  return (
    <Text testID="names">
      {contacts.contacts.map((contact) => contact.name).join(',')}
    </Text>
  );
}

function nativeContact(
  emails: string[],
): Awaited<ReturnType<typeof Contacts.getContactsAsync>> {
  return {
    data: [
      {
        id: 'one',
        name: 'Friend',
        contactType: Contacts.ContactTypes.Person,
        emails: emails.map((email) => ({ email, label: 'home' })),
      },
    ],
    hasNextPage: false,
    hasPreviousPage: false,
  };
}

describe('ContactsProvider', () => {
  const originalOS = Platform.OS;
  const storage = new Map<string, string>();
  beforeEach(() => {
    jest.clearAllMocks();
    storage.clear();
    jest
      .mocked(AsyncStorage.getItem)
      .mockReset()
      .mockImplementation(async (key) => storage.get(key) ?? null);
    jest
      .mocked(AsyncStorage.setItem)
      .mockReset()
      .mockImplementation(async (key, value) => {
        storage.set(key, value);
      });
    Platform.OS = 'android';
    jest
      .mocked(useAuth)
      .mockReturnValue({ user: { uid: 'user-1' } } as ReturnType<
        typeof useAuth
      >);
  });
  afterEach(() => {
    Platform.OS = originalOS;
  });

  it('does not request contacts before sign-in', async () => {
    jest
      .mocked(useAuth)
      .mockReturnValue({ user: null } as ReturnType<typeof useAuth>);
    await render(
      <ContactsProvider>
        <Consumer />
      </ContactsProvider>,
    );
    expect(Contacts.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(contacts.contacts).toEqual([]);
    expect(contacts.loading).toBe(false);
  });

  it('shows denied permissions without fabricated contacts and can retry', async () => {
    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(denied);
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    await render(
      <ContactsProvider>
        <Consumer />
      </ContactsProvider>,
    );
    await waitFor(() =>
      expect(contacts.error).toContain('Contact access is off'),
    );
    expect(contacts.contacts).toEqual([]);
    expect(Contacts.getContactsAsync).not.toHaveBeenCalled();

    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(granted);
    jest.mocked(Contacts.getContactsAsync).mockResolvedValue({
      data: [
        {
          id: 'real-contact',
          name: 'Test Contact',
          contactType: Contacts.ContactTypes.Person,
        },
      ],
      hasNextPage: false,
      hasPreviousPage: false,
    });
    await act(async () => contacts.refreshContacts());
    expect(contacts.error).toBeNull();
    expect(contacts.contacts.map((contact) => contact.id)).toEqual([
      'real-contact',
    ]);
    log.mockRestore();
  });

  it('clears previously loaded contacts when a refresh fails', async () => {
    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(granted);
    jest.mocked(Contacts.getContactsAsync).mockResolvedValue({
      data: [
        {
          id: 'real-contact',
          name: 'Test Contact',
          contactType: Contacts.ContactTypes.Person,
        },
      ],
      hasNextPage: false,
      hasPreviousPage: false,
    });
    await render(
      <ContactsProvider>
        <Consumer />
      </ContactsProvider>,
    );
    await waitFor(() => expect(contacts.contacts).toHaveLength(1));
    jest
      .mocked(Contacts.getContactsAsync)
      .mockRejectedValueOnce(new Error('Device contacts unavailable'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => contacts.refreshContacts());
    expect(contacts.contacts).toEqual([]);
    expect(contacts.error).toBe('Device contacts unavailable');
    log.mockRestore();
  });

  it('discards a contact load that finishes after sign-out', async () => {
    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(granted);
    let resolve!: (
      result: Awaited<ReturnType<typeof Contacts.getContactsAsync>>,
    ) => void;
    jest.mocked(Contacts.getContactsAsync).mockReturnValueOnce(
      new Promise((result) => {
        resolve = result;
      }),
    );
    const screen = await render(
      <ContactsProvider>
        <Consumer />
      </ContactsProvider>,
    );
    await waitFor(() => expect(Contacts.getContactsAsync).toHaveBeenCalled());
    jest
      .mocked(useAuth)
      .mockReturnValue({ user: null } as ReturnType<typeof useAuth>);
    await screen.rerender(
      <ContactsProvider>
        <Consumer />
      </ContactsProvider>,
    );
    await act(async () =>
      resolve({
        data: [
          {
            id: 'old-contact',
            name: 'Old Contact',
            contactType: Contacts.ContactTypes.Person,
          },
        ],
        hasNextPage: false,
        hasPreviousPage: false,
      }),
    );
    expect(contacts.contacts).toEqual([]);
    expect(contacts.loading).toBe(false);
  });

  it('matches all email addresses only on request and leaves ambiguous account matches unbound', async () => {
    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(granted);
    jest.mocked(Contacts.getContactsAsync).mockResolvedValue({
      data: [
        {
          id: 'one',
          name: 'One',
          contactType: Contacts.ContactTypes.Person,
          emails: [
            { email: 'old@example.com', label: 'home' },
            { email: 'friend@example.com', label: 'work' },
          ],
        },
        {
          id: 'two',
          name: 'Two',
          contactType: Contacts.ContactTypes.Person,
          emails: [
            { email: 'a@example.com', label: 'home' },
            { email: 'b@example.com', label: 'work' },
          ],
        },
      ],
      hasNextPage: false,
      hasPreviousPage: false,
    });
    jest.mocked(IdentityService.prototype.matchEmails).mockResolvedValue(
      new Map([
        ['friend@example.com', 'friend'],
        ['a@example.com', 'account-a'],
        ['b@example.com', 'account-b'],
      ]),
    );
    const screen = await render(
      <ContactsProvider>
        <Consumer />
      </ContactsProvider>,
    );
    await waitFor(() => expect(contacts.contacts).toHaveLength(2));
    expect(IdentityService.prototype.matchEmails).not.toHaveBeenCalled();
    await act(async () => contacts.matchContacts());
    expect(contacts.contacts[0].userId).toBe('friend');
    expect(contacts.contacts[1].userId).toBeUndefined();
    expect(contacts.contacts[1].ambiguousMatch).toBe(true);
    expect(contacts.matchesChecked).toBe(true);
    await screen.unmount();
    jest.mocked(IdentityService.prototype.matchEmails).mockClear();
    await render(
      <ContactsProvider>
        <Consumer />
      </ContactsProvider>,
    );
    expect(contacts.contacts[0].userId).toBe('friend');
    expect(contacts.contacts[1].ambiguousMatch).toBe(true);
    expect(contacts.contacts[1].userId).toBeUndefined();
    expect(contacts.matchesChecked).toBe(true);
    await act(async () => contacts.refreshContacts());
    expect(contacts.contacts[0].userId).toBe('friend');
    expect(IdentityService.prototype.matchEmails).not.toHaveBeenCalled();
    jest
      .mocked(IdentityService.prototype.matchEmails)
      .mockResolvedValueOnce(new Map());
    await act(async () => contacts.matchContacts());
    await act(async () => contacts.refreshContacts());
    expect(
      contacts.contacts.every(
        (contact) => !contact.userId && !contact.ambiguousMatch,
      ),
    ).toBe(true);
    expect(contacts.matchesChecked).toBe(true);
  });

  it('invalidates an email-changed contact until all its emails have been checked again', async () => {
    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(granted);
    jest
      .mocked(Contacts.getContactsAsync)
      .mockResolvedValue(nativeContact([' Friend@Example.com ']));
    jest
      .mocked(IdentityService.prototype.matchEmails)
      .mockResolvedValue(new Map([['friend@example.com', 'friend']]));
    await render(
      <ContactsProvider>
        <Consumer />
      </ContactsProvider>,
    );
    await act(async () => contacts.matchContacts());
    expect(contacts.contacts[0].userId).toBe('friend');
    jest
      .mocked(Contacts.getContactsAsync)
      .mockResolvedValue(
        nativeContact(['friend@example.com', 'other@example.com']),
      );
    await act(async () => contacts.refreshContacts());
    expect(contacts.contacts[0].userId).toBeUndefined();
    expect(contacts.matchesChecked).toBe(false);
    expect(IdentityService.prototype.matchEmails).toHaveBeenCalledTimes(1);
    jest.mocked(IdentityService.prototype.matchEmails).mockResolvedValue(
      new Map([
        ['friend@example.com', 'friend'],
        ['other@example.com', 'other'],
      ]),
    );
    await act(async () => contacts.matchContacts());
    expect(contacts.contacts[0].ambiguousMatch).toBe(true);
    expect(contacts.contacts[0].userId).toBeUndefined();
  });

  it('restores only the signed-in account cache without exposing matches across account switches', async () => {
    const seen: Array<{ uid: string | undefined; match: string | undefined }> =
      [];
    function ScopedConsumer() {
      contacts = useContacts();
      const { user } = useAuth();
      seen.push({ uid: user?.uid, match: contacts.contacts[0]?.userId });
      return <Text>Contacts</Text>;
    }
    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(granted);
    jest
      .mocked(Contacts.getContactsAsync)
      .mockResolvedValue(nativeContact(['friend@example.com']));
    jest
      .mocked(IdentityService.prototype.matchEmails)
      .mockResolvedValue(new Map([['friend@example.com', 'friend']]));
    const screen = await render(
      <ContactsProvider>
        <ScopedConsumer />
      </ContactsProvider>,
    );
    await act(async () => contacts.matchContacts());
    jest
      .mocked(useAuth)
      .mockReturnValue({ user: { uid: 'user-2' } } as ReturnType<
        typeof useAuth
      >);
    await screen.rerender(
      <ContactsProvider>
        <ScopedConsumer />
      </ContactsProvider>,
    );
    expect(contacts.contacts[0].userId).toBeUndefined();
    expect(contacts.matchesChecked).toBe(false);
    jest
      .mocked(useAuth)
      .mockReturnValue({ user: { uid: 'user-1' } } as ReturnType<
        typeof useAuth
      >);
    await screen.rerender(
      <ContactsProvider>
        <ScopedConsumer />
      </ContactsProvider>,
    );
    expect(contacts.contacts[0].userId).toBe('friend');
    expect(IdentityService.prototype.matchEmails).toHaveBeenCalledTimes(1);
    expect(
      seen
        .filter((entry) => entry.uid === 'user-2')
        .every((entry) => entry.match === undefined),
    ).toBe(true);
  });

  it('discards an in-flight lookup after account switching without persisting stale results', async () => {
    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(granted);
    jest
      .mocked(Contacts.getContactsAsync)
      .mockResolvedValue(nativeContact(['friend@example.com']));
    let finish!: (result: Map<string, string>) => void;
    jest.mocked(IdentityService.prototype.matchEmails).mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const screen = await render(
      <ContactsProvider>
        <Consumer />
      </ContactsProvider>,
    );
    let lookup!: Promise<void>;
    await act(async () => {
      lookup = contacts.matchContacts();
    });
    jest
      .mocked(useAuth)
      .mockReturnValue({ user: { uid: 'user-2' } } as ReturnType<
        typeof useAuth
      >);
    await screen.rerender(
      <ContactsProvider>
        <Consumer />
      </ContactsProvider>,
    );
    await act(async () => {
      finish(new Map([['friend@example.com', 'friend']]));
      await lookup;
    });
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    expect(contacts.contacts[0].userId).toBeUndefined();
    expect(contacts.matching).toBe(false);
  });

  it('reports failed saves and invalid cached data without fabricating matches or hiding native contacts', async () => {
    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(granted);
    jest
      .mocked(Contacts.getContactsAsync)
      .mockResolvedValue(nativeContact(['friend@example.com']));
    jest
      .mocked(IdentityService.prototype.matchEmails)
      .mockResolvedValue(new Map([['friend@example.com', 'friend']]));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await render(
        <ContactsProvider>
          <Consumer />
        </ContactsProvider>,
      );
      jest
        .mocked(AsyncStorage.setItem)
        .mockRejectedValueOnce(new Error('storage unavailable'));
      await act(async () => contacts.matchContacts());
      expect(contacts.matchingError).toMatch(/could not be saved/);
      expect(contacts.matchesChecked).toBe(false);
      await act(async () => contacts.matchContacts());
      expect(contacts.matchingError).toBeNull();
      expect(contacts.contacts[0].userId).toBe('friend');
      jest
        .mocked(AsyncStorage.getItem)
        .mockResolvedValueOnce(
          '{"schemaVersion":1,"checkedEmails":[{}],"matches":[]}',
        );
      await act(async () => contacts.refreshContacts());
      expect(contacts.contacts[0].name).toBe('Friend');
      expect(contacts.contacts[0].userId).toBeUndefined();
      expect(contacts.matchingError).toMatch(/could not be restored/);
      expect(contacts.error).toBeNull();
      expect(log).toHaveBeenCalledTimes(2);
    } finally {
      log.mockRestore();
    }
  });
});
