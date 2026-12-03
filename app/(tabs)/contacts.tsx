import { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Pressable,
  Image,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { User, Users, Search, X, ChevronRight } from 'lucide-react-native';
import { useTheme } from '@/context/ThemeContext';
import { useContacts, Contact } from '@/context/ContactsContext';
import { useGroups } from '@/context/GroupContext';
import { SharedCalendars } from '@/components/SharedCalendars';
import { useAuth } from '@/context/AuthContext';

export default function ContactsScreen() {
  const {
    contacts,
    loading,
    error,
    refreshContacts,
    matching,
    matchingError,
    matchesChecked,
    matchContacts,
  } = useContacts();
  const { user } = useAuth();
  const { getContactGroups } = useGroups();
  const { isDark } = useTheme();
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState('');
  const [matchedOnly, setMatchedOnly] = useState(matchesChecked);
  const matchedContacts = useMemo(
    () => contacts.filter((contact) => contact.userId),
    [contacts],
  );
  const emailContactCount = useMemo(
    () =>
      contacts.filter((contact) =>
        (contact.emails ?? (contact.email ? [contact.email] : [])).some(
          (email) => email.trim().length > 0,
        ),
      ).length,
    [contacts],
  );
  useEffect(() => {
    if (matchesChecked) {
      setMatchedOnly(true);
      setSearchQuery('');
    }
  }, [matchesChecked]);
  const filteredContacts = useMemo(() => {
    const terms = searchQuery.toLowerCase().trim().split(/\s+/);
    return (matchedOnly ? matchedContacts : contacts).filter((contact) => {
      const text =
        `${contact.name} ${(contact.emails ?? (contact.email ? [contact.email] : [])).join(' ')} ${contact.phoneNumbers?.map((phone) => phone.number).join(' ') ?? ''}`.toLowerCase();
      return terms.every((term) => text.includes(term));
    });
  }, [contacts, matchedContacts, matchedOnly, searchQuery]);

  const renderContact = ({ item }: { item: Contact }) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`View ${item.name}'s profile`}
      style={[styles.card, isDark && styles.cardDark]}
      onPress={() =>
        router.push({ pathname: '/contact/[id]', params: { id: item.id } })
      }
    >
      {item.image?.uri ? (
        <Image source={{ uri: item.image.uri }} style={styles.avatar} />
      ) : (
        <View style={[styles.avatar, styles.placeholder]}>
          <User size={24} color={isDark ? '#94a3b8' : '#64748b'} />
        </View>
      )}
      <View style={styles.details}>
        <Text
          numberOfLines={1}
          style={[styles.name, isDark && styles.textLight]}
        >
          {item.name}
        </Text>
        <Text numberOfLines={1} style={styles.muted}>
          {item.phoneNumbers?.[0]?.number || item.email}
        </Text>
        {item.userId && <Text style={styles.retry}>On Spackl</Text>}
        {item.ambiguousMatch && (
          <Text style={styles.error}>
            Multiple Spackl accounts match this contact&apos;s emails.
          </Text>
        )}
        {getContactGroups(item.id).map((group) => (
          <Text key={group.id} numberOfLines={1} style={styles.muted}>
            {group.name}
          </Text>
        ))}
      </View>
      <ChevronRight size={20} color="#64748b" />
    </Pressable>
  );

  if (loading && contacts.length === 0) {
    return (
      <View style={[styles.center, isDark && styles.containerDark]}>
        <ActivityIndicator size="large" color="#0891b2" />
      </View>
    );
  }

  return (
    <View style={[styles.container, isDark && styles.containerDark]}>
      <View style={[styles.search, isDark && styles.cardDark]}>
        <Search size={20} color="#64748b" />
        <TextInput
          style={[styles.input, isDark && styles.textLight]}
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search contacts..."
          placeholderTextColor="#64748b"
        />
        {searchQuery.length > 0 && (
          <Pressable
            accessibilityLabel="Clear search"
            onPress={() => setSearchQuery('')}
          >
            <X size={20} color="#64748b" />
          </Pressable>
        )}
      </View>
      <View style={styles.filters}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show all contacts"
          accessibilityState={{ selected: !matchedOnly }}
          style={[
            styles.filter,
            isDark && styles.cardDark,
            !matchedOnly && styles.filterSelected,
          ]}
          onPress={() => setMatchedOnly(false)}
        >
          <Text style={[styles.filterLabel, isDark && styles.textLight]}>
            All contacts ({contacts.length})
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show Spackl contacts"
          accessibilityState={{ selected: matchedOnly }}
          style={[
            styles.filter,
            isDark && styles.cardDark,
            matchedOnly && styles.filterSelected,
          ]}
          onPress={() => setMatchedOnly(true)}
        >
          <Text style={[styles.filterLabel, isDark && styles.textLight]}>
            Spackl ({matchedContacts.length})
          </Text>
        </Pressable>
      </View>
      <FlatList
        style={styles.contactList}
        data={filteredContacts}
        keyExtractor={(contact) => contact.id}
        renderItem={renderContact}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={refreshContacts} />
        }
        ListHeaderComponent={
          <>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Manage groups"
              style={[styles.groupsButton, isDark && styles.cardDark]}
              onPress={() => router.push('/groups')}
            >
              <Users size={24} color="#0891b2" />
              <Text style={[styles.groupsLabel, isDark && styles.textLight]}>
                Manage Groups
              </Text>
              <ChevronRight size={24} color="#64748b" />
            </Pressable>
            <View style={styles.discovery}>
              <Text style={styles.muted}>
                Match contacts by their verified Spackl email. Phone numbers
                alone are not matched. Finding a contact does not share
                calendars. Matches are saved on this phone; use Find Spackl
                contacts to refresh them.
              </Text>
              <Pressable
                accessibilityRole="button"
                style={styles.action}
                disabled={matching || loading}
                onPress={() => {
                  if (!user?.emailVerified) {
                    router.push('/account');
                    return;
                  }
                  Alert.alert(
                    'Find Spackl contacts?',
                    "Send your contacts' email addresses to Firebase for exact account lookups? Names, phone numbers, and calendar data are not sent.",
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Find Contacts',
                        onPress: () => {
                          void matchContacts();
                        },
                      },
                    ],
                  );
                }}
              >
                <Text style={styles.retry}>
                  {matching
                    ? 'Finding contacts...'
                    : user?.emailVerified
                      ? 'Find Spackl contacts'
                      : 'Verify email to find Spackl contacts'}
                </Text>
              </Pressable>
              {matchingError && (
                <Text accessibilityRole="alert" style={styles.error}>
                  {matchingError}
                </Text>
              )}
              <Text style={styles.muted}>
                {emailContactCount} of {contacts.length} contacts have email
                addresses.
              </Text>
              {matchesChecked && (
                <Text style={styles.muted}>
                  Matching complete: {matchedContacts.length} Spackl contacts.
                </Text>
              )}
              {matchesChecked && matchedContacts.length === 0 && (
                <Text style={styles.muted}>
                  Save the person&apos;s verified Spackl email in this
                  phone&apos;s contacts. They must enable Contact Discovery on
                  their own account. Pull down to refresh after editing
                  contacts, then use Find Spackl contacts again.
                </Text>
              )}
              <Pressable
                accessibilityRole="button"
                style={styles.action}
                onPress={() => router.push('/account')}
              >
                <Text style={styles.retry}>My Discovery Settings</Text>
              </Pressable>
            </View>
            {error && (
              <View style={styles.message}>
                <Text accessibilityRole="alert" style={styles.error}>
                  {error}
                </Text>
                <Pressable onPress={refreshContacts}>
                  <Text style={styles.retry}>Retry</Text>
                </Pressable>
              </View>
            )}
            <View style={styles.listHeading}>
              <Text
                accessibilityRole="header"
                style={[styles.name, isDark && styles.textLight]}
              >
                {matchedOnly ? 'Spackl Contacts' : 'All Contacts'}
              </Text>
              <Text style={styles.muted}>
                Tap a contact for their profile, groups and shared availability.
              </Text>
            </View>
          </>
        }
        ListFooterComponent={<SharedCalendars />}
        ListEmptyComponent={
          !error ? (
            <Text style={[styles.muted, styles.empty]}>
              {matching
                ? 'Looking up your contacts...'
                : searchQuery.trim()
                  ? 'No contacts match your search.'
                  : matchedOnly
                    ? matchesChecked
                      ? 'No Spackl contacts found.'
                      : 'Use Find Spackl contacts to check for matches, or choose All contacts.'
                    : 'No device contacts found. Add a contact, then pull down to refresh.'}
            </Text>
          ) : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  containerDark: { backgroundColor: '#0f172a' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  search: {
    margin: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#ffffff',
    flexDirection: 'row',
    alignItems: 'center',
  },
  input: { flex: 1, minWidth: 0, padding: 12, color: '#0f172a' },
  filters: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 8,
    gap: 8,
  },
  filter: {
    flex: 1,
    minHeight: 44,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: 'transparent',
    justifyContent: 'center',
  },
  filterSelected: { borderColor: '#0891b2' },
  filterLabel: {
    color: '#0f172a',
    fontFamily: 'Inter_600SemiBold',
    textAlign: 'center',
  },
  contactList: { flex: 1 },
  groupsButton: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#ffffff',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  groupsLabel: {
    flex: 1,
    fontFamily: 'Inter_600SemiBold',
    fontSize: 16,
    color: '#0f172a',
  },
  discovery: { paddingTop: 8 },
  action: { minHeight: 44, justifyContent: 'center' },
  listHeading: { marginTop: 8, marginBottom: 12 },
  empty: { paddingVertical: 12 },
  list: { padding: 16 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    marginBottom: 12,
    borderRadius: 12,
    backgroundColor: '#ffffff',
  },
  cardDark: { backgroundColor: '#1e293b' },
  avatar: { width: 40, height: 40, borderRadius: 20 },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#e2e8f0',
  },
  details: { flex: 1, minWidth: 0, marginLeft: 12, marginRight: 8 },
  name: { fontFamily: 'Inter_600SemiBold', fontSize: 16, color: '#0f172a' },
  muted: { color: '#64748b', marginTop: 4 },
  textLight: { color: '#f8fafc' },
  message: { padding: 16 },
  error: { color: '#dc2626' },
  retry: { color: '#0891b2', marginTop: 8 },
});
