import { useMemo, useState } from 'react';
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
    contacts, loading, error, refreshContacts,
    matching, matchingError, matchesChecked, matchContacts,
  } = useContacts();
  const { user } = useAuth();
  const { getContactGroups } = useGroups();
  const { isDark } = useTheme();
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState('');
  const filteredContacts = useMemo(() => {
    const terms = searchQuery.toLowerCase().trim().split(/\s+/);
    return contacts.filter((contact) => {
      const text =
        `${contact.name} ${contact.email ?? ''} ${contact.phoneNumbers?.map((phone) => phone.number).join(' ') ?? ''}`.toLowerCase();
      return terms.every((term) => text.includes(term));
    });
  }, [contacts, searchQuery]);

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
        <Text style={[styles.name, isDark && styles.textLight]}>
          {item.name}
        </Text>
        <Text style={styles.muted}>
          {item.phoneNumbers?.[0]?.number || item.email}
        </Text>
        {item.userId && <Text style={styles.retry}>On Spackl</Text>}
        {item.ambiguousMatch && (
          <Text style={styles.error}>Multiple Spackl accounts match this contact&apos;s emails.</Text>
        )}
        {getContactGroups(item.id).map((group) => (
          <Text key={group.id} style={styles.muted}>
            {group.name}
          </Text>
        ))}
      </View>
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
          Find accounts that opted in to discovery using your contacts&apos; emails.
          This does not share calendars. Phone-only contacts are not matched yet.
        </Text>
        <Pressable
          accessibilityRole="button"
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
                { text: 'Find Contacts', onPress: () => { void matchContacts(); } },
              ],
            );
          }}
        >
          <Text style={styles.retry}>
            {matching ? 'Finding contacts...' : user?.emailVerified ? 'Find Spackl contacts' : 'Verify email to find Spackl contacts'}
          </Text>
        </Pressable>
        {matchingError && <Text accessibilityRole="alert" style={styles.error}>{matchingError}</Text>}
        {matchesChecked && (
          <Text style={styles.muted}>
            {contacts.filter((contact) => contact.userId).length} matched contact(s).
            Unmatched contacts may not have opted in or may use a different email.
          </Text>
        )}
      </View>
      <SharedCalendars />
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
      <FlatList
        data={filteredContacts}
        keyExtractor={(contact) => contact.id}
        renderItem={renderContact}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={refreshContacts} />
        }
        ListEmptyComponent={
          !error ? <Text style={styles.muted}>No contacts found</Text> : null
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
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: '#ffffff',
    flexDirection: 'row',
    alignItems: 'center',
  },
  input: { flex: 1, padding: 12, color: '#0f172a' },
  groupsButton: {
    marginHorizontal: 16,
    padding: 16,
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
  discovery: { paddingHorizontal: 16, paddingTop: 12 },
  list: { padding: 16 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    marginBottom: 12,
    borderRadius: 12,
    backgroundColor: '#ffffff',
  },
  cardDark: { backgroundColor: '#1e293b' },
  avatar: { width: 48, height: 48, borderRadius: 24 },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#e2e8f0',
  },
  details: { flex: 1, marginLeft: 12 },
  name: { fontFamily: 'Inter_600SemiBold', fontSize: 16, color: '#0f172a' },
  muted: { color: '#64748b', marginTop: 4 },
  textLight: { color: '#f8fafc' },
  message: { padding: 16 },
  error: { color: '#dc2626' },
  retry: { color: '#0891b2', marginTop: 8 },
});
