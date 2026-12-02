import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, ChevronRight, Plus, Users } from 'lucide-react-native';
import { useTheme } from '@/context/ThemeContext';
import { useContacts } from '@/context/ContactsContext';
import { useGroups } from '@/context/GroupContext';

export default function GroupsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();
  const {
    groups, loading, error, addGroup, renameGroup, removeGroup,
    addMemberToGroup, removeMemberFromGroup,
  } = useGroups();
  const {
    contacts, loading: contactsLoading, error: contactsError, refreshContacts,
  } = useContacts();
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const selected = groups.find((group) => group.id === selectedId);
  const editing = creating || selectedId !== null;
  const disabled = busy || loading;
  const canSaveName = !disabled && !!name.trim() &&
    (creating || (!!selected && name.trim() !== selected.name));
  const availableContacts = contacts.filter((contact) =>
    !selected?.members.some((member) => member.id === contact.id) &&
    contact.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const closeEditor = () => {
    setCreating(false);
    setSelectedId(null);
    setName('');
    setSearch('');
  };

  const performChange = async (
    operation: () => Promise<boolean>,
    onSuccess?: () => void,
  ) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      if (await operation()) onSuccess?.();
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };

  const confirmDelete = () => {
    if (!selected || disabled) return;
    const group = selected;
    Alert.alert(
      'Delete group?',
      `Delete "${group.name}"? Your contacts and existing event invitations will not be deleted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Group',
          style: 'destructive',
          onPress: () => {
            void performChange(() => removeGroup(group.id), closeEditor);
          },
        },
      ],
    );
  };

  const textStyle = [styles.text, isDark && styles.textLight];
  const cardStyle = [styles.card, isDark && styles.cardDark];
  const inputStyle = [styles.input, isDark && styles.inputDark];

  return (
    <View style={[
      styles.container, isDark && styles.containerDark,
      { paddingTop: insets.top, paddingBottom: insets.bottom },
    ]}>
      <View style={[styles.header, isDark && styles.cardDark]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={editing ? 'Back to groups' : 'Back to contacts'}
          style={styles.back}
          disabled={busy}
          onPress={editing ? closeEditor : () => router.back()}
        >
          <ArrowLeft size={24} color={isDark ? '#f8fafc' : '#0f172a'} />
        </Pressable>
        <Text accessibilityRole="header" style={[styles.title, isDark && styles.textLight]}>
          {creating ? 'New Group' : selected ? 'Edit Group' : 'Groups'}
        </Text>
      </View>
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
      )}
      {!editing ? (
        <FlatList
          data={groups}
          keyExtractor={(group) => group.id}
          contentContainerStyle={styles.content}
          ListHeaderComponent={
            <Pressable
              accessibilityRole="button"
              style={[styles.primary, disabled && styles.disabled]}
              disabled={disabled}
              onPress={() => {
                setName('');
                setCreating(true);
              }}
            >
              <Plus size={20} color="#ffffff" />
              <Text style={styles.primaryText}>Create Group</Text>
            </Pressable>
          }
          ListEmptyComponent={loading ? (
            <ActivityIndicator accessibilityLabel="Loading groups" color="#0891b2" />
          ) : !error ? (
            <Text style={styles.muted}>No groups yet. Create one to organize your contacts.</Text>
          ) : null}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Manage ${item.name}`}
              style={cardStyle}
              onPress={() => {
                setName(item.name);
                setSearch('');
                setSelectedId(item.id);
              }}
            >
              <Users size={24} color="#0891b2" />
              <View style={styles.details}>
                <Text style={textStyle}>{item.name}</Text>
                <Text style={styles.muted}>
                  {item.members.length} member{item.members.length === 1 ? '' : 's'}
                </Text>
              </View>
              <ChevronRight size={24} color="#64748b" />
            </Pressable>
          )}
        />
      ) : !creating && !selected ? (
        <Text accessibilityRole="alert" style={styles.error}>
          This group is no longer available. Go back to your groups.
        </Text>
      ) : (
        <FlatList
          data={selected ? availableContacts : []}
          keyExtractor={(contact) => contact.id}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          ListHeaderComponent={
            <View>
              <Text style={textStyle}>Group name</Text>
              <TextInput
                accessibilityLabel="Group name"
                placeholder="Enter group name"
                placeholderTextColor="#64748b"
                style={inputStyle}
                value={name}
                onChangeText={setName}
                maxLength={100}
                editable={!disabled}
              />
              <Pressable
                accessibilityRole="button"
                style={[styles.primary, !canSaveName && styles.disabled]}
                disabled={!canSaveName}
                onPress={() => {
                  if (creating) {
                    void performChange(() => addGroup(name.trim()), closeEditor);
                  } else if (selected) {
                    void performChange(() => renameGroup(selected.id, name.trim()));
                  }
                }}
              >
                <Text style={styles.primaryText}>
                  {busy ? 'Saving...' : creating ? 'Create Group' : 'Save Name'}
                </Text>
              </Pressable>
              {creating ? (
                <Text style={styles.muted}>Create the group, then open it to add contacts.</Text>
              ) : selected && (
                <>
                  <Text accessibilityRole="header" style={[styles.sectionTitle, isDark && styles.textLight]}>
                    Members ({selected.members.length})
                  </Text>
                  <Text style={styles.muted}>Member changes are saved immediately.</Text>
                  {selected.members.length === 0 && (
                    <Text style={styles.muted}>No members yet.</Text>
                  )}
                  {selected.members.map((member) => (
                    <View key={member.id} style={cardStyle}>
                      <Text style={[textStyle, styles.details]}>{member.name}</Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${member.name} from group`}
                        disabled={disabled}
                        style={styles.action}
                        onPress={() => {
                          void performChange(() => removeMemberFromGroup(selected.id, member.id));
                        }}
                      >
                        <Text style={styles.dangerText}>Remove</Text>
                      </Pressable>
                    </View>
                  ))}
                  <Pressable
                    accessibilityRole="button"
                    style={[styles.deleteButton, disabled && styles.disabled]}
                    disabled={disabled}
                    onPress={confirmDelete}
                  >
                    <Text style={styles.dangerText}>Delete Group</Text>
                  </Pressable>
                  <Text accessibilityRole="header" style={[styles.sectionTitle, isDark && styles.textLight]}>
                    Add Contacts
                  </Text>
                  <TextInput
                    accessibilityLabel="Search contacts by name"
                    placeholder="Search contacts by name..."
                    placeholderTextColor="#64748b"
                    style={inputStyle}
                    value={search}
                    onChangeText={setSearch}
                  />
                  {contactsError && (
                    <View>
                      <Text accessibilityRole="alert" style={styles.error}>{contactsError}</Text>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Retry loading contacts"
                        style={styles.action}
                        onPress={refreshContacts}
                      >
                        <Text style={styles.link}>Retry</Text>
                      </Pressable>
                    </View>
                  )}
                  {contactsLoading && <ActivityIndicator color="#0891b2" />}
                </>
              )}
            </View>
          }
          ListEmptyComponent={selected && !contactsLoading && !contactsError ? (
            <Text style={styles.muted}>
              {search.trim() ? 'No matching contacts to add.' : 'No more contacts to add.'}
            </Text>
          ) : null}
          renderItem={({ item }) => (
            <View style={cardStyle}>
              <Text style={[textStyle, styles.details]}>{item.name}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Add ${item.name} to group`}
                disabled={disabled}
                style={styles.action}
                onPress={() => {
                  if (selected) {
                    void performChange(() => addMemberToGroup(selected.id, item));
                  }
                }}
              >
                <Text style={styles.link}>Add</Text>
              </Pressable>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  containerDark: { backgroundColor: '#0f172a' },
  header: {
    flexDirection: 'row', alignItems: 'center', padding: 16,
    backgroundColor: '#ffffff',
  },
  back: { padding: 12, marginRight: 8 },
  title: { flex: 1, fontFamily: 'Inter_600SemiBold', fontSize: 22, color: '#0f172a' },
  sectionTitle: {
    fontFamily: 'Inter_600SemiBold', fontSize: 18, color: '#0f172a',
    marginTop: 24, marginBottom: 8,
  },
  content: { padding: 16, paddingBottom: 32 },
  text: { fontFamily: 'Inter_500Medium', fontSize: 16, color: '#0f172a' },
  textLight: { color: '#f8fafc' },
  muted: { color: '#64748b', marginVertical: 8 },
  card: {
    flexDirection: 'row', alignItems: 'center', padding: 12, gap: 12,
    backgroundColor: '#ffffff', borderRadius: 12, marginTop: 12,
  },
  cardDark: { backgroundColor: '#1e293b' },
  details: { flex: 1 },
  input: {
    color: '#0f172a', backgroundColor: '#ffffff', fontSize: 16,
    padding: 16, borderRadius: 12, marginVertical: 12,
  },
  inputDark: { backgroundColor: '#1e293b', color: '#f8fafc' },
  primary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 8, backgroundColor: '#0891b2', padding: 16, borderRadius: 12,
  },
  primaryText: { color: '#ffffff', fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  disabled: { opacity: 0.5 },
  action: { padding: 12 },
  deleteButton: { padding: 16, alignItems: 'center', marginTop: 16 },
  dangerText: { color: '#dc2626', fontFamily: 'Inter_600SemiBold' },
  link: { color: '#0891b2', fontFamily: 'Inter_600SemiBold' },
  error: { padding: 16, color: '#dc2626' },
});
