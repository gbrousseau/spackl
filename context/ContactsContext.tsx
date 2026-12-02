import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import * as Contacts from 'expo-contacts/legacy';
import { Platform } from 'react-native';
import { useAuth } from '@/context/AuthContext';
import { IdentityService } from '@/services/IdentityService';

export type Contact = {
  id: string;
  name: string;
  email?: string;
  emails?: string[];
  userId?: string;
  ambiguousMatch?: boolean;
  phoneNumbers?: Array<{ number: string; label: string }>;
  shared?: boolean;
  imageAvailable?: boolean;
  image?: { uri: string };
};

interface ContactsContextType {
  contacts: Contact[];
  loading: boolean;
  error: string | null;
  getContact: (id: string) => Contact | undefined;
  refreshContacts: () => Promise<void>;
  clearError: () => void;
  matching: boolean;
  matchingError: string | null;
  matchesChecked: boolean;
  matchContacts: () => Promise<void>;
}

const ContactsContext = createContext<ContactsContextType>({
  contacts: [],
  loading: false,
  error: null,
  getContact: () => undefined,
  refreshContacts: async () => {},
  clearError: () => {},
  matching: false,
  matchingError: null,
  matchesChecked: false,
  matchContacts: async () => {},
});

export function ContactsProvider({ children }: { children: React.ReactNode }) {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [matching, setMatching] = useState(false);
  const [matchingError, setMatchingError] = useState<string | null>(null);
  const [matchesChecked, setMatchesChecked] = useState(false);
  const { user } = useAuth();
  const userId = user?.uid;
  const requestId = useRef(0);

  const refreshContacts = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setContacts([]);
    setMatching(false);
    setMatchingError(null);
    setMatchesChecked(false);
    setError(null);
    if (!userId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      if (Platform.OS === 'web') {
        throw new Error('Device contacts are not available in a browser. Use the Android or iOS app.');
      }
      const { status } = await Contacts.requestPermissionsAsync();
      if (status !== 'granted') {
        throw new Error('Contact access is off. Enable contacts in your device settings, then retry.');
      }
      const { data } = await Contacts.getContactsAsync({
        fields: [
          Contacts.Fields.Name,
          Contacts.Fields.PhoneNumbers,
          Contacts.Fields.Emails,
          Contacts.Fields.Image,
        ],
      });

      if (currentRequest !== requestId.current) return;
      setContacts(data.flatMap(contact => contact.id ? [{
        id: contact.id,
        name: contact.name || '',
        email: contact.emails?.[0]?.email,
        emails: contact.emails?.flatMap((entry) => entry.email ? [entry.email] : []),
        phoneNumbers: contact.phoneNumbers?.map(phone => ({
          number: phone.number || '',
          label: phone.label || 'mobile',
        })),
        shared: false,
        imageAvailable: !!contact.image,
        image: contact.image?.uri ? { uri: contact.image.uri } : undefined,
      }] : []));
    } catch (error) {
      console.error('Error loading contacts:', error);
      if (currentRequest === requestId.current) {
        setError(error instanceof Error ? error.message : 'Failed to load contacts. Please retry.');
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [userId]);

  const matchContacts = async () => {
    const currentRequest = requestId.current;
    setMatching(true);
    setMatchingError(null);
    setMatchesChecked(false);
    setContacts((previous) => previous.map(({ userId: _matchedId, ambiguousMatch: _ambiguous, ...contact }) => contact));
    try {
      if (!user) throw new Error('Sign in before finding Spackl contacts.');
      const matches = await new IdentityService(user).matchEmails(
        contacts.flatMap((contact) => contact.emails ?? (contact.email ? [contact.email] : [])),
      );
      if (requestId.current !== currentRequest) return;
      setContacts((previous) => previous.map((contact) => {
        const ids = new Set(
          (contact.emails ?? (contact.email ? [contact.email] : []))
            .map((email) => matches.get(email.trim().toLowerCase()))
            .filter((id): id is string => !!id),
        );
        // Do not bind a local contact to an arbitrary account if several emails match.
        return ids.size === 1 ? { ...contact, userId: [...ids][0] }
          : ids.size > 1 ? { ...contact, ambiguousMatch: true } : contact;
      }));
      setMatchesChecked(true);
    } catch (error) {
      console.error('Error matching Spackl contacts:', error);
      if (requestId.current === currentRequest)
        setMatchingError(error instanceof Error ? error.message : 'Could not find Spackl contacts. Please retry.');
    } finally {
      if (requestId.current === currentRequest) setMatching(false);
    }
  };

  useEffect(() => {
    refreshContacts();
    return () => { requestId.current++; };
  }, [refreshContacts]);

  return (
    <ContactsContext.Provider value={{
      contacts,
      loading,
      error,
      getContact: id => contacts.find(contact => contact.id === id),
      refreshContacts,
      clearError: () => setError(null),
      matching,
      matchingError,
      matchesChecked,
      matchContacts,
    }}>
      {children}
    </ContactsContext.Provider>
  );
}

export const useContacts = () => useContext(ContactsContext);
