import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Calendar from 'expo-calendar/legacy';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { useContacts } from '@/context/ContactsContext';
import { AvailabilityService, privateBusyBlocksEnabled, SharingGrant } from '@/services/AvailabilityService';
import { useSync } from '@/context/SyncContext';

export default function SharingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, identityRevision } = useAuth();
  const { isDark } = useTheme();
  const { contacts } = useContacts();
  const sync = useSync();
  const blocksEnabled = privateBusyBlocksEnabled();
  const service = useMemo(() => user ? new AvailabilityService(user.uid) : null, [user?.uid]);
  const [calendars, setCalendars] = useState<Calendar.Calendar[]>([]);
  const [calendarError, setCalendarError] = useState<string | null>(null);
  const [privateBlockCount, setPrivateBlockCount] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [grants, setGrants] = useState<SharingGrant[]>([]);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const generation = useRef(0);
  const pending = useRef(false);
  useFocusEffect(useCallback(() => {
    let active = true;
    generation.current++;
    pending.current = false;
    setReady(false);
    setError(null);
    setMessage(null);
    setCalendars([]);
    setCalendarError(null);
    setPrivateBlockCount(0);
    setGrants([]);
    if (!service || !user?.emailVerified) return;
    setBusy(true);
    const calendarResult = service.calendars().then(
      (loaded) => ({ loaded, error: null }),
      (error: unknown) => {
        console.error('Error loading phone calendars:', error);
        return { loaded: [] as Calendar.Calendar[], error: error instanceof Error ? error.message : 'Could not load phone calendars.' };
      },
    );
    Promise.all([
      calendarResult,
      service.selectedCalendars(),
      service.grants('outgoing'),
      blocksEnabled ? service.privateSchedule() : Promise.resolve(null),
    ])
      .then(([calendarResult, ids, permissions, schedule]) => {
        if (!active) return;
        setCalendars(calendarResult.loaded);
        setCalendarError(calendarResult.error);
        setPrivateBlockCount(schedule?.blocks.length ?? 0);
        setSelected(ids);
        setGrants(permissions);
        setReady(true);
      })
      .catch((error) => {
        console.error('Error loading sharing settings:', error);
        if (active) setError(error instanceof Error ? error.message : 'Could not load sharing settings.');
      })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; generation.current++; };
  }, [service, user?.emailVerified, identityRevision, retry, blocksEnabled]));
  const change = async (operation: () => Promise<void>, success: string) => {
    if (!service || busy || !ready || pending.current) return;
    const request = generation.current;
    pending.current = true;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await operation();
      const permissions = await service.grants('outgoing');
      if (generation.current !== request) return;
      setGrants(permissions);
      setMessage(success);
    } catch (error) {
      console.error('Error updating availability sharing:', error);
      if (generation.current === request)
        setError(error instanceof Error ? error.message : 'Could not update sharing.');
    } finally {
      if (generation.current === request) {
        pending.current = false;
        setBusy(false);
      }
    }
  };
  const matched = [...new Map(contacts.filter((contact) => contact.userId && contact.userId !== user?.uid)
    .map((contact) => [contact.userId, contact])).values()];
  const needsPublication = !sync.settings.confirmed;
  const automaticDisabled = busy || sync.syncing || !ready || needsPublication;
  const text = [styles.text, isDark && styles.textLight];
  return (
    <ScrollView style={[styles.container, isDark && styles.dark, { paddingTop: insets.top }]}
      contentContainerStyle={{ padding: 24, paddingBottom: insets.bottom + 32 }}>
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => router.back()}>
        <Text style={styles.link}>Back</Text>
      </Pressable>
      <Text accessibilityRole="header" style={[styles.title, isDark && styles.textLight]}>Private Busy/Free Sharing</Text>
      <Text style={text}>
        Share only busy times for today and the next 90 days. Titles, locations, notes,
        attendees, and event IDs are never published. Free and cancelled events are excluded.
        All-day events block the full day. Automatic publication is optional on each phone.
      </Text>
      {blocksEnabled && <Pressable accessibilityRole="button" style={styles.button}
        onPress={() => router.push('/busy-blocks')}>
        <Text style={styles.link}>Manage Private Busy Blocks</Text>
      </Pressable>}
      {!user?.emailVerified ? (
        <Pressable accessibilityRole="button" style={styles.button} onPress={() => router.push('/account')}>
          <Text style={styles.link}>Verify email before sharing</Text>
        </Pressable>
      ) : (
        <>
          {busy && <ActivityIndicator color="#0891b2" />}
          {error && (
            <View>
              <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
              <Pressable accessibilityRole="button" style={styles.button} onPress={() => setRetry((value) => value + 1)}>
                <Text style={styles.link}>Reload Settings</Text>
              </Pressable>
            </View>
          )}
          {message && <Text accessibilityRole="alert" style={text}>{message}</Text>}
          <Text accessibilityRole="header" style={[styles.title, isDark && styles.textLight]}>Selected Calendars</Text>
          {calendarError && <Text accessibilityRole="alert" style={styles.error}>
            Phone calendars unavailable: {calendarError} {blocksEnabled ? 'Private blocks can still be managed without a phone calendar.' : ''}
          </Text>}
          {ready && !calendarError && calendars.length === 0 && <Text style={text}>
            No device calendars are available. {blocksEnabled ? 'You can share private blocks without one.' : 'Add a calendar on this phone first.'}
          </Text>}
          {calendars.map((calendar) => (
            <Pressable key={calendar.id} accessibilityRole="checkbox"
              accessibilityLabel={calendar.title} accessibilityState={{ checked: selected.includes(calendar.id), disabled: busy }}
              disabled={busy} style={styles.button}
              onPress={() => setSelected((previous) => previous.includes(calendar.id)
                ? previous.filter((id) => id !== calendar.id) : [...previous, calendar.id])}>
              <Text style={text}>{selected.includes(calendar.id) ? '[x]' : '[ ]'} {calendar.title}</Text>
            </Pressable>
          ))}
          {blocksEnabled && ready && selected.length > 0 && <Pressable accessibilityRole="button"
            disabled={busy} style={styles.button} onPress={() => setSelected([])}>
            <Text style={styles.link}>Use private blocks only (no phone calendars)</Text>
          </Pressable>}
          <Pressable accessibilityRole="button" disabled={busy || !ready || (!blocksEnabled && selected.length === 0)}
            style={styles.button} onPress={() => {
              if (!service) return;
              Alert.alert('Publish busy times?', blocksEnabled && selected.length === 0 && privateBlockCount === 0
                ? 'No phone calendars or private blocks are selected. This will replace your previous availability and show the whole published window as free. Continue?'
                : blocksEnabled
                ? 'Busy intervals from the selected calendars and your private blocks will be uploaded. This replaces your previous publication and is visible to contacts you have granted access.'
                : 'Only busy intervals from the selected calendars will be uploaded. This replaces your previous publication and is visible to contacts you have granted access.',
                [{ text: 'Cancel', style: 'cancel' }, { text: 'Publish', onPress: () => {
                  void change(() => sync.publish(selected), 'Availability published. Viewers treat publications over 24 hours old as unknown.');
                } }]);
            }}>
            <Text style={styles.link}>Publish / Refresh Availability</Text>
          </Pressable>
          <Text style={text}>Changing the selection takes effect only when you publish again.</Text>
          <Text accessibilityRole="header" style={[styles.title, isDark && styles.textLight]}>Automatic Updates on This Phone</Text>
          <Text style={text}>
            Off by default. Publish on this phone first, then enable updates
            when you sign in, reopen the app, and every five minutes while it is open.
            Only your last published selection is used. No new sharing permissions are granted.
          </Text>
          <Switch accessibilityLabel="Automatic availability updates"
            value={sync.settings.enabled} disabled={automaticDisabled}
            accessibilityState={{ disabled: automaticDisabled }}
            onValueChange={(enabled) => { void change(() => sync.setAutomatic(enabled),
              enabled ? 'Automatic updates enabled on this phone.' : 'Automatic updates disabled on this phone.'); }} />
          <Text style={text}>Saved calendars on this phone: {sync.settings.calendarIds.length}</Text>
          {needsPublication && <Text style={text}>
            First use Publish / Refresh Availability above to save this phone&apos;s
            selection. Existing published availability alone does not enable automatic updates.
          </Text>}
          {sync.syncing && <Text style={text}>Synchronizing calendars...</Text>}
          {sync.lastSynced && <Text style={text}>Last calendar sync: {sync.lastSynced.toLocaleString()}</Text>}
          {sync.error && <Text accessibilityRole="alert" style={styles.error}>{sync.error}</Text>}
          <Pressable accessibilityRole="button" disabled={sync.syncing} style={styles.button}
            onPress={() => { void sync.syncNow(); }}>
            <Text style={styles.link}>Sync Now</Text>
          </Pressable>
          <Text accessibilityRole="header" style={[styles.title, isDark && styles.textLight]}>Who Can View My Availability</Text>
          {grants.map((grant) => (
            <View key={grant.id} style={styles.row}>
              <Text style={[text, styles.grow]}>
                {contacts.find((contact) => contact.userId === grant.recipientUid)?.name || 'Previously authorized Spackl contact'}
              </Text>
              <Pressable accessibilityRole="button" disabled={busy || !ready} style={styles.button}
                accessibilityLabel={`Revoke sharing ${grant.recipientUid}`}
                onPress={() => { if (service) void change(() => service.revoke(grant.recipientUid), 'Sharing revoked. This contact can no longer read your availability.'); }}>
                <Text style={styles.error}>Revoke</Text>
              </Pressable>
            </View>
          ))}
          {ready && grants.length === 0 && <Text style={text}>No one has access yet.</Text>}
          {matched.filter((contact) => !grants.some((grant) => grant.recipientUid === contact.userId)).map((contact) => (
            <Pressable key={contact.id} accessibilityRole="button" disabled={busy || !ready} style={styles.button}
              accessibilityLabel={`Share availability with ${contact.name}`}
              onPress={() => {
                Alert.alert('Share availability?', `Allow ${contact.name} to view your published busy/free times? This does not share event details.`,
                  [{ text: 'Cancel', style: 'cancel' }, { text: 'Share', onPress: () => {
                    const recipientUid = contact.userId;
                    if (recipientUid && service) void change(() => service.share(recipientUid), 'Sharing enabled for this contact.');
                  } }]);
              }}>
              <Text style={styles.link}>Share with {contact.name}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" style={styles.button} onPress={() => router.push('/(tabs)/contacts')}>
            <Text style={styles.link}>Find Spackl contacts to share with</Text>
          </Pressable>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  dark: { backgroundColor: '#0f172a' },
  text: { color: '#334155', lineHeight: 22, marginVertical: 8 },
  textLight: { color: '#f8fafc' },
  title: { color: '#0f172a', fontSize: 20, fontFamily: 'Inter_600SemiBold', marginVertical: 16 },
  button: { paddingVertical: 12 },
  link: { color: '#0891b2', fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  error: { color: '#dc2626' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  grow: { flex: 1 },
});
