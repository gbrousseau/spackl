import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from 'react';
import * as Contacts from 'expo-contacts/legacy';
import { Platform } from 'react-native';
import { useAuth } from '@/context/AuthContext';
import { IdentityService } from '@/services/IdentityService';
import {
  ContactMatchCacheService,
  restoreContactMatches,
} from '@/services/ContactMatchCacheService';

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
  const [contactsOwner, setContactsOwner] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [matching, setMatching] = useState(false);
  const [matchingError, setMatchingError] = useState<string | null>(null);
  const [matchesChecked, setMatchesChecked] = useState(false);
  const { user } = useAuth();
  const userId = user?.uid;
  const sameAccount = contactsOwner === userId;
  const visibleContacts = sameAccount ? contacts : [];
  const requestId = useRef(0);
  const matchId = useRef(0);
  const currentUserId = useRef(userId);
  currentUserId.current = userId;

  const refreshContacts = useCallback(async () => {
    const currentRequest = ++requestId.current;
    matchId.current++;
    const isCurrent = () =>
      currentRequest === requestId.current && currentUserId.current === userId;
    setContacts([]);
    setMatching(false);
    setMatchingError(null);
    setMatchesChecked(false);
    setError(null);
    if (!userId) {
      setContactsOwner(undefined);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      if (Platform.OS === 'web') {
        throw new Error(
          'Device contacts are not available in a browser. Use the Android or iOS app.',
        );
      }
      const { status } = await Contacts.requestPermissionsAsync();
      if (status !== 'granted') {
        throw new Error(
          'Contact access is off. Enable contacts in your device settings, then retry.',
        );
      }
      const { data } = await Contacts.getContactsAsync({
        fields: [
          Contacts.Fields.Name,
          Contacts.Fields.PhoneNumbers,
          Contacts.Fields.Emails,
          Contacts.Fields.Image,
        ],
      });

      if (!isCurrent()) return;
      const loaded: Contact[] = data.flatMap((contact) =>
        contact.id
          ? [
              {
                id: contact.id,
                name: contact.name || '',
                email: contact.emails?.[0]?.email,
                emails: contact.emails?.flatMap((entry) =>
                  entry.email ? [entry.email] : [],
                ),
                phoneNumbers: contact.phoneNumbers?.map((phone) => ({
                  number: phone.number || '',
                  label: phone.label || 'mobile',
                })),
                shared: false,
                imageAvailable: !!contact.image,
                image: contact.image?.uri
                  ? { uri: contact.image.uri }
                  : undefined,
              },
            ]
          : [],
      );
      setContactsOwner(userId);
      setContacts(loaded);
      try {
        const saved = await new ContactMatchCacheService(userId).load();
        if (!isCurrent()) return;
        if (saved) {
          const restored = restoreContactMatches(loaded, saved);
          setContacts(restored.contacts);
          setMatchesChecked(restored.matchesChecked);
        }
      } catch (error) {
        console.error('Error restoring saved Spackl contacts:', error);
        if (isCurrent())
          setMatchingError(
            'Saved Spackl contacts could not be restored. Use Find Spackl contacts again.',
          );
      }
    } catch (error) {
      console.error('Error loading contacts:', error);
      if (isCurrent()) {
        setContactsOwner(userId);
        setError(
          error instanceof Error
            ? error.message
            : 'Failed to load contacts. Please retry.',
        );
      }
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [userId]);

  const matchContacts = async () => {
    const currentRequest = requestId.current;
    const currentMatch = ++matchId.current;
    const uid = user?.uid;
    const isCurrent = () =>
      requestId.current === currentRequest &&
      matchId.current === currentMatch &&
      currentUserId.current === uid;
    let saving = false;
    setMatching(true);
    setMatchingError(null);
    setMatchesChecked(false);
    setContacts((previous) =>
      previous.map(
        ({ userId: _matchedId, ambiguousMatch: _ambiguous, ...contact }) =>
          contact,
      ),
    );
    try {
      if (!user) throw new Error('Sign in before finding Spackl contacts.');
      const emails = visibleContacts.flatMap(
        (contact) => contact.emails ?? (contact.email ? [contact.email] : []),
      );
      const matches = await new IdentityService(user).matchEmails(emails);
      if (!isCurrent()) return;
      saving = true;
      const saved = await new ContactMatchCacheService(user.uid).save(
        emails,
        matches,
      );
      if (!isCurrent()) return;
      const restored = restoreContactMatches(visibleContacts, saved);
      setContacts(restored.contacts);
      setMatchesChecked(restored.matchesChecked);
    } catch (error) {
      console.error(
        saving
          ? 'Error saving Spackl contacts:'
          : 'Error matching Spackl contacts:',
        error,
      );
      if (isCurrent())
        setMatchingError(
          saving
            ? 'Spackl contacts were found, but could not be saved on this phone. Try Find Spackl contacts again.'
            : error instanceof Error
              ? error.message
              : 'Could not find Spackl contacts. Please retry.',
        );
    } finally {
      if (isCurrent()) setMatching(false);
    }
  };

  useEffect(() => {
    refreshContacts();
    return () => {
      requestId.current++;
    };
  }, [refreshContacts]);

  return (
    <ContactsContext.Provider
      value={{
        contacts: visibleContacts,
        loading: sameAccount ? loading : !!userId,
        error: sameAccount ? error : null,
        getContact: (id) =>
          visibleContacts.find((contact) => contact.id === id),
        refreshContacts,
        clearError: () => setError(null),
        matching: sameAccount && matching,
        matchingError: sameAccount ? matchingError : null,
        matchesChecked: sameAccount && matchesChecked,
        matchContacts,
      }}
    >
      {children}
    </ContactsContext.Provider>
  );
}

export const useContacts = () => useContext(ContactsContext);
