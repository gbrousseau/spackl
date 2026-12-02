import React from 'react';
import { Text, Platform } from 'react-native';
import { act, render, waitFor } from '@testing-library/react-native';
import * as Contacts from 'expo-contacts/legacy';
import { useAuth } from '@/context/AuthContext';
import { ContactsProvider, useContacts } from '@/context/ContactsContext';
import { IdentityService } from '@/services/IdentityService';

jest.mock('@/services/IdentityService');
jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('expo-contacts/legacy', () => ({
  ContactTypes: { Person: 'person' },
  PermissionStatus: { DENIED: 'denied', GRANTED: 'granted' },
  Fields: { Name: 'name', PhoneNumbers: 'phoneNumbers', Emails: 'emails', Image: 'image' },
  requestPermissionsAsync: jest.fn(),
  getContactsAsync: jest.fn(),
}));

let contacts: ReturnType<typeof useContacts>;
const denied: Contacts.ContactsPermissionResponse = {
  status: Contacts.PermissionStatus.DENIED, granted: false, canAskAgain: true, expires: 'never',
};
const granted: Contacts.ContactsPermissionResponse = {
  status: Contacts.PermissionStatus.GRANTED, granted: true, canAskAgain: true, expires: 'never',
};
function Consumer() {
  contacts = useContacts();
  return <Text testID="names">{contacts.contacts.map(contact => contact.name).join(',')}</Text>;
}

describe('ContactsProvider', () => {
  const originalOS = Platform.OS;
  beforeEach(() => {
    jest.clearAllMocks();
    Platform.OS = 'android';
    jest.mocked(useAuth).mockReturnValue({ user: { uid: 'user-1' } } as ReturnType<typeof useAuth>);
  });
  afterEach(() => { Platform.OS = originalOS; });

  it('does not request contacts before sign-in', async () => {
    jest.mocked(useAuth).mockReturnValue({ user: null } as ReturnType<typeof useAuth>);
    await render(<ContactsProvider><Consumer /></ContactsProvider>);
    expect(Contacts.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(contacts.contacts).toEqual([]);
    expect(contacts.loading).toBe(false);
  });

  it('shows denied permissions without fabricated contacts and can retry', async () => {
    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(denied);
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    await render(<ContactsProvider><Consumer /></ContactsProvider>);
    await waitFor(() => expect(contacts.error).toContain('Contact access is off'));
    expect(contacts.contacts).toEqual([]);
    expect(Contacts.getContactsAsync).not.toHaveBeenCalled();

    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(granted);
    jest.mocked(Contacts.getContactsAsync).mockResolvedValue({
      data: [{ id: 'real-contact', name: 'Test Contact', contactType: Contacts.ContactTypes.Person }],
      hasNextPage: false, hasPreviousPage: false,
    });
    await act(async () => contacts.refreshContacts());
    expect(contacts.error).toBeNull();
    expect(contacts.contacts.map(contact => contact.id)).toEqual(['real-contact']);
    log.mockRestore();
  });

  it('clears previously loaded contacts when a refresh fails', async () => {
    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(granted);
    jest.mocked(Contacts.getContactsAsync).mockResolvedValue({
      data: [{ id: 'real-contact', name: 'Test Contact', contactType: Contacts.ContactTypes.Person }],
      hasNextPage: false, hasPreviousPage: false,
    });
    await render(<ContactsProvider><Consumer /></ContactsProvider>);
    await waitFor(() => expect(contacts.contacts).toHaveLength(1));
    jest.mocked(Contacts.getContactsAsync).mockRejectedValueOnce(new Error('Device contacts unavailable'));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => contacts.refreshContacts());
    expect(contacts.contacts).toEqual([]);
    expect(contacts.error).toBe('Device contacts unavailable');
    log.mockRestore();
  });

  it('discards a contact load that finishes after sign-out', async () => {
    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(granted);
    let resolve!: (result: Awaited<ReturnType<typeof Contacts.getContactsAsync>>) => void;
    jest.mocked(Contacts.getContactsAsync).mockReturnValueOnce(
      new Promise(result => { resolve = result; })
    );
    const screen = await render(<ContactsProvider><Consumer /></ContactsProvider>);
    await waitFor(() => expect(Contacts.getContactsAsync).toHaveBeenCalled());
    jest.mocked(useAuth).mockReturnValue({ user: null } as ReturnType<typeof useAuth>);
    await screen.rerender(<ContactsProvider><Consumer /></ContactsProvider>);
    await act(async () => resolve({
      data: [{ id: 'old-contact', name: 'Old Contact', contactType: Contacts.ContactTypes.Person }],
      hasNextPage: false, hasPreviousPage: false,
    }));
    expect(contacts.contacts).toEqual([]);
    expect(contacts.loading).toBe(false);
  });

  it('matches all email addresses only on request and leaves ambiguous account matches unbound', async () => {
    jest.mocked(Contacts.requestPermissionsAsync).mockResolvedValue(granted);
    jest.mocked(Contacts.getContactsAsync).mockResolvedValue({
      data: [
        { id: 'one', name: 'One', contactType: Contacts.ContactTypes.Person, emails: [{ email: 'old@example.com', label: 'home' }, { email: 'friend@example.com', label: 'work' }] },
        { id: 'two', name: 'Two', contactType: Contacts.ContactTypes.Person, emails: [{ email: 'a@example.com', label: 'home' }, { email: 'b@example.com', label: 'work' }] },
      ],
      hasNextPage: false, hasPreviousPage: false,
    });
    jest.mocked(IdentityService.prototype.matchEmails).mockResolvedValue(new Map([
      ['friend@example.com', 'friend'], ['a@example.com', 'account-a'], ['b@example.com', 'account-b'],
    ]));
    await render(<ContactsProvider><Consumer /></ContactsProvider>);
    await waitFor(() => expect(contacts.contacts).toHaveLength(2));
    expect(IdentityService.prototype.matchEmails).not.toHaveBeenCalled();
    await act(async () => contacts.matchContacts());
    expect(contacts.contacts[0].userId).toBe('friend');
    expect(contacts.contacts[1].userId).toBeUndefined();
    expect(contacts.matchesChecked).toBe(true);
  });
});
