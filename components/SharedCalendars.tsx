import { useCallback, useMemo, useState } from 'react';
import { AppState, View, Text, StyleSheet, Pressable } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { useContacts } from '@/context/ContactsContext';
import { AvailabilityService, SharingGrant } from '@/services/AvailabilityService';
import { useSync } from '@/context/SyncContext';

export function SharedCalendars() {
  const { isDark } = useTheme();
  const router = useRouter();
  const { user, identityRevision } = useAuth();
  const { contacts } = useContacts();
  const { revision } = useSync();
  const service = useMemo(() => user ? new AvailabilityService(user.uid) : null, [user?.uid]);
  const [incoming, setIncoming] = useState<SharingGrant[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  useFocusEffect(useCallback(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setRetry((value) => value + 1);
    });
    return () => subscription.remove();
  }, []));
  useFocusEffect(useCallback(() => {
    let active = true;
    setIncoming([]);
    setError(null);
    if (!service || !user?.emailVerified) return;
    service.grants('incoming').then((grants) => { if (active) setIncoming(grants); })
      .catch((error) => {
        console.error('Error loading shared calendars:', error);
        if (active) setError('Could not load shared calendars. Retry.');
      });
    return () => { active = false; };
  }, [service, user?.emailVerified, identityRevision, retry, revision]));
  return (
    <View style={styles.container}>
      <Text style={[styles.title, isDark && styles.textLight]}>
        Calendar Sharing
      </Text>
      <Text style={styles.description}>
        Share only busy/free times with selected Spackl contacts. Event details
        remain private. Enable optional automatic updates on this phone in sharing settings.
      </Text>
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => router.push('/sharing')}>
        <Text style={styles.link}>Manage Calendar Sharing</Text>
      </Pressable>
      {error && (
        <>
          <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
          <Pressable accessibilityRole="button" style={styles.button} onPress={() => setRetry((value) => value + 1)}>
            <Text style={styles.link}>Retry Shared Calendars</Text>
          </Pressable>
        </>
      )}
      {incoming.map((grant) => (
        <Pressable key={grant.id} accessibilityRole="button" style={styles.button}
          onPress={() => router.push({ pathname: '/availability/[uid]', params: { uid: grant.ownerId } })}>
          <Text style={styles.link}>
            View availability: {contacts.find((contact) => contact.userId === grant.ownerId)?.name || 'Spackl contact'}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16 },
  title: { fontFamily: 'Inter_600SemiBold', fontSize: 16, color: '#0f172a' },
  textLight: { color: '#f8fafc' },
  description: { color: '#64748b', marginTop: 8 },
  button: { paddingVertical: 12 },
  link: { color: '#0891b2', fontFamily: 'Inter_600SemiBold' },
  error: { color: '#dc2626' },
});
