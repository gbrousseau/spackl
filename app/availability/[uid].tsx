import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addDays, format, startOfDay } from 'date-fns';
import { doc, onSnapshot } from 'firebase/firestore';
import { FIREBASE_FIRESTORE } from '@/firebaseConfig';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { Availability, AvailabilityService, dayAvailability, grantId } from '@/services/AvailabilityService';
import { readDate } from '@/types/calendar';

export default function AvailabilityScreen() {
  const params = useLocalSearchParams();
  const ownerId = typeof params.uid === 'string' ? params.uid : '';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, identityRevision } = useAuth();
  const { isDark } = useTheme();
  const service = useMemo(() => user ? new AvailabilityService(user.uid) : null, [user?.uid]);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [day, setDay] = useState(startOfDay(new Date()));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accessDenied, setAccessDenied] = useState(false);
  const [retry, setRetry] = useState(0);
  const [clock, setClock] = useState(Date.now());
  useFocusEffect(useCallback(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      setAvailability(null);
      if (state === 'active') setRetry((value) => value + 1);
    });
    return () => subscription.remove();
  }, []));
  useFocusEffect(useCallback(() => {
    let active = true;
    let revoked = false;
    let authorized = ownerId === user?.uid;
    let loaded: Availability | null = null;
    let readFailed = false;
    setLoading(true);
    setError(null);
    setAccessDenied(false);
    setAvailability(null);
    setClock(Date.now());
    const deny = () => {
      revoked = true;
      authorized = false;
      loaded = null;
      if (active) {
        setAvailability(null);
        setAccessDenied(true);
        setError(null);
        setLoading(false);
      }
    };
    const handleFailure = (error: unknown, context: string) => {
      // Revocation makes outstanding reads/listeners obsolete, including their errors.
      if (!active || revoked) return;
      if (error && typeof error === 'object' && 'code' in error && error.code === 'permission-denied') {
        console.info('Shared availability access is not granted.');
        deny();
        return;
      }
      readFailed = true;
      console.error(context, error);
      setAvailability(null);
      setError(error instanceof Error ? error.message : 'Could not load availability. Check your connection and refresh.');
      setLoading(false);
    };
    if (!user || !service || !ownerId || !user.emailVerified) {
      setError('Verify your email before viewing shared availability.');
      setLoading(false);
      return;
    }
    const unsubscribe = ownerId === user.uid ? () => {} : onSnapshot(
      doc(FIREBASE_FIRESTORE, 'sharingGrants', grantId(ownerId, user.uid)),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!active || revoked || AppState.currentState !== 'active') return;
        if (snapshot.metadata.fromCache) {
          authorized = false;
          if (active) {
            setAvailability(null);
            setError('A live connection is required to verify availability access.');
          }
          return;
        }
        if (!snapshot.exists() || snapshot.data().ownerId !== ownerId ||
            snapshot.data().recipientUid !== user.uid) {
          deny();
        } else if (active && !revoked) {
          authorized = true;
          if (!readFailed) {
            setError(null);
            setAvailability(loaded);
          }
        }
      },
      (error) => {
        handleFailure(error, 'Availability permission listener failed:');
      },
    );
    let lastPublication: number | undefined;
    const publicationSubscription = onSnapshot(
      doc(FIREBASE_FIRESTORE, 'availability', ownerId),
      { includeMetadataChanges: true },
      (snapshot) => {
        if (!active || revoked || AppState.currentState !== 'active' || snapshot.metadata.fromCache) return;
        try {
          const version = snapshot.exists()
            ? readDate(snapshot.data().publishedAt, 'availability publication').valueOf() : 0;
          if ((lastPublication !== undefined && lastPublication !== version) ||
              (loaded && loaded.publishedAt.valueOf() !== version)) {
            setAvailability(null);
            setRetry((value) => value + 1);
          }
          lastPublication = version;
        } catch (error) {
          console.error('Invalid availability publication:', error);
          readFailed = true;
          setAvailability(null);
          setError('The shared publication is invalid. Refresh availability.');
        }
      },
      (error) => {
        handleFailure(error, 'Availability update listener failed:');
      },
    );
    const timer = setInterval(() => { if (active) setClock(Date.now()); }, 60000);
    service.read(ownerId).then((result) => {
      if (!active || revoked) return;
      loaded = result;
      if (lastPublication !== undefined &&
          lastPublication !== (result?.publishedAt.valueOf() ?? 0)) {
        loaded = null;
        setAvailability(null);
        setRetry((value) => value + 1);
        return;
      }
      if (authorized && AppState.currentState === 'active' && !readFailed)
        setAvailability(result);
    }).catch((error) => {
      handleFailure(error, 'Error reading shared availability:');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; clearInterval(timer); unsubscribe(); publicationSubscription(); };
  }, [service, ownerId, user?.uid, user?.emailVerified, identityRevision, retry]));
  const dayEnd = addDays(day, 1);
  const covered = availability && day >= availability.windowStart && dayEnd <= availability.windowEnd;
  const stale = availability && clock - availability.publishedAt.valueOf() > 24 * 60 * 60 * 1000;
  const text = [styles.text, isDark && styles.textLight];
  return (
    <ScrollView style={[styles.container, isDark && styles.dark, { paddingTop: insets.top }]}
      contentContainerStyle={{ padding: 24, paddingBottom: insets.bottom + 32 }}>
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => router.back()}>
        <Text style={styles.link}>Back</Text>
      </Pressable>
      <Text accessibilityRole="header" style={[styles.title, isDark && styles.textLight]}>Shared Busy/Free Availability</Text>
      <Text style={text}>No event details are shared. Times are shown in your phone&apos;s time zone.</Text>
      {loading && <ActivityIndicator color="#0891b2" />}
      {accessDenied && <Text accessibilityRole="alert" style={text}>
        You do not currently have access to this availability. It may not be shared
        with you, or access may have been revoked. Refresh once sharing access is available.
      </Text>}
      {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      <Pressable accessibilityRole="button" disabled={loading} style={styles.button} onPress={() => setRetry((value) => value + 1)}>
        <Text style={styles.link}>Refresh Availability</Text>
      </Pressable>
      {!loading && !error && !accessDenied && !availability && <Text style={text}>Availability has not been published. Free times are unknown.</Text>}
      {availability && !error && (
        <>
          <Text style={text}>Published {format(availability.publishedAt, 'MMM d, yyyy HH:mm')}</Text>
          <View style={styles.row}>
            <Pressable accessibilityRole="button" style={styles.button} onPress={() => setDay(addDays(day, -1))}>
              <Text style={styles.link}>Previous Day</Text>
            </Pressable>
            <Pressable accessibilityRole="button" style={styles.button} onPress={() => setDay(addDays(day, 1))}>
              <Text style={styles.link}>Next Day</Text>
            </Pressable>
          </View>
          <Text style={[styles.title, isDark && styles.textLight]}>{format(day, 'EEEE, MMM d, yyyy')}</Text>
          {stale ? <Text accessibilityRole="alert" style={styles.error}>This publication is over 24 hours old. Current free times are unknown; ask your contact to publish again.</Text>
            : !covered ? <Text style={text}>This day is outside the published range. Availability is unknown.</Text>
              : dayAvailability(availability.blocks, day, dayEnd).map((interval) => (
                <View key={interval.startDate.toISOString()} style={[styles.interval, isDark && styles.intervalDark]}>
                  <Text style={text}>{interval.busy ? 'Busy' : 'Free'}</Text>
                  <Text style={text}>{format(interval.startDate, 'HH:mm')} - {interval.endDate.valueOf() === dayEnd.valueOf() ? '24:00' : format(interval.endDate, 'HH:mm')}</Text>
                </View>
              ))}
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
  button: { paddingVertical: 16 },
  link: { color: '#0891b2', fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  error: { color: '#dc2626', marginVertical: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  interval: { padding: 16, backgroundColor: '#ffffff', borderRadius: 12, marginBottom: 8 },
  intervalDark: { backgroundColor: '#1e293b' },
});
