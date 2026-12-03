import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { format } from 'date-fns';
import { DateTimePicker } from '@/components/DateTimePicker';
import { useAuth } from '@/context/AuthContext';
import { useSync } from '@/context/SyncContext';
import { useTheme } from '@/context/ThemeContext';
import { PrivateBusyBlock, PrivateBusySchedule, readPrivateBusyBlock } from '@/lib/privateBusyBlocks';
import { AvailabilityService, privateBusyBlocksEnabled } from '@/services/AvailabilityService';

const weekdays = [
  { day: 1, label: 'Mon' }, { day: 2, label: 'Tue' }, { day: 3, label: 'Wed' },
  { day: 4, label: 'Thu' }, { day: 5, label: 'Fri' }, { day: 6, label: 'Sat' },
  { day: 7, label: 'Sun' },
];

type Form = {
  id: string;
  label: string;
  kind: 'once' | 'weekly';
  start: Date;
  end: Date;
  startTime: Date;
  endTime: Date;
  until: Date;
  hasEndDate: boolean;
  weekdays: number[];
  timeZone: string | null;
};

function localDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}

function withMinute(date: Date, minute: number): Date {
  const result = new Date(date);
  result.setHours(Math.floor(minute / 60), minute % 60, 0, 0);
  return result;
}

function timeForMinute(minute: number): Date {
  for (let month = 0; month < 12; month++) {
    const time = withMinute(new Date(2000, month, 15, 12), minute);
    if (time.getHours() * 60 + time.getMinutes() === minute) return time;
  }
  throw new Error('This phone cannot represent the block time. Check its time zone settings.');
}

function currentTimeZone(): string | null {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
}

function newForm(id: string): Form {
  const start = new Date();
  start.setSeconds(0, 0);
  const end = new Date(start.valueOf() + 60 * 60 * 1000);
  return {
    id, label: '', kind: 'once', start, end, startTime: start, endTime: end, until: new Date(start),
    hasEndDate: false, weekdays: [1, 2, 3, 4, 5], timeZone: currentTimeZone(),
  };
}

function editForm(block: PrivateBusyBlock): Form {
  if (block.kind === 'once') {
    const form = newForm(block.id);
    return { ...form, label: block.label, start: new Date(block.startMillis), end: new Date(block.endMillis) };
  }
  const start = localDate(block.startDate);
  return {
    id: block.id, label: block.label, kind: 'weekly',
    start,
    end: start,
    startTime: timeForMinute(block.startMinute),
    endTime: timeForMinute(block.endMinute),
    until: localDate(block.endDate ?? block.startDate),
    hasEndDate: block.endDate !== null,
    weekdays: block.weekdays,
    timeZone: block.timeZone,
  };
}

function makeBlock(form: Form): PrivateBusyBlock {
  const base = { id: form.id, label: form.label.trim() };
  if (form.kind === 'once')
    return readPrivateBusyBlock({
      ...base, kind: 'once', startMillis: form.start.valueOf(), endMillis: form.end.valueOf(),
    });
  if (!form.timeZone) throw new Error('Your phone did not provide a time zone. Set a time zone in phone settings and try again.');
  if (!form.weekdays.length) throw new Error('Select at least one weekday.');
  return readPrivateBusyBlock({
    ...base,
    kind: 'weekly',
    timeZone: form.timeZone,
    startDate: format(form.start, 'yyyy-MM-dd'),
    endDate: form.hasEndDate ? format(form.until, 'yyyy-MM-dd') : null,
    weekdays: form.weekdays,
    startMinute: form.startTime.getHours() * 60 + form.startTime.getMinutes(),
    endMinute: form.endTime.getHours() * 60 + form.endTime.getMinutes(),
  });
}

function describe(block: PrivateBusyBlock): string {
  if (block.kind === 'once')
    return `${format(new Date(block.startMillis), 'MMM d, yyyy h:mm a')} - ${format(new Date(block.endMillis), 'MMM d, yyyy h:mm a')}`;
  const time = (minute: number) => {
    const date = withMinute(new Date(2000, 0, 15, 12), minute);
    return format(date, 'h:mm a');
  };
  const days = weekdays.filter(({ day }) => block.weekdays.includes(day)).map(({ label }) => label).join(', ');
  return `${days}, ${time(block.startMinute)} - ${time(block.endMinute)}${block.endMinute <= block.startMinute ? ' (ends next day)' : ''}\n${block.timeZone}; from ${block.startDate}${block.endDate ? ` through ${block.endDate}` : ', no end date'}`;
}

export default function BusyBlocksScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, identityRevision } = useAuth();
  const { isDark } = useTheme();
  const sync = useSync();
  const blocksEnabled = privateBusyBlocksEnabled();
  const service = useMemo(() => user ? new AvailabilityService(user.uid) : null, [user?.uid]);
  const [schedule, setSchedule] = useState<PrivateBusySchedule | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const generation = useRef(0);
  const pending = useRef(false);

  useFocusEffect(useCallback(() => {
    const request = ++generation.current;
    pending.current = false;
    setSaving(false);
    setLoading(false);
    setSchedule(null);
    setForm(null);
    setError(null);
    setMessage(null);
    if (!blocksEnabled || !service || !user?.emailVerified) return;
    setLoading(true);
    service.privateSchedule().then((result) => {
      if (generation.current === request) setSchedule(result);
    }).catch((failure: unknown) => {
      console.error('Unable to load private busy blocks:', failure);
      if (generation.current === request)
        setError(failure instanceof Error ? failure.message : 'Could not load private busy blocks.');
    }).finally(() => {
      if (generation.current === request) setLoading(false);
    });
    return () => { generation.current++; };
  }, [service, user?.emailVerified, identityRevision, reload, blocksEnabled]));

  const update = (patch: Partial<Form>) => setForm((current) => current ? { ...current, ...patch } : current);
  const apply = async (operation: () => Promise<void>) => {
    if (!schedule || saving || pending.current || !service) return;
    const request = generation.current;
    pending.current = true;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      await operation();
      if (generation.current !== request) return;
      setForm(null);
      try {
        const fresh = await service.privateSchedule();
        if (generation.current === request) {
          setSchedule(fresh);
          setMessage('Private blocks and shared availability updated.');
        }
      } catch (failure) {
        console.error('Unable to refresh published private blocks:', failure);
        if (generation.current === request) {
          setSchedule(null);
          setError('The update was published, but the list could not be refreshed. Reload before making another change.');
        }
      }
    } catch (failure) {
      console.error('Unable to update private busy blocks:', failure);
      if (generation.current === request)
        setError(failure instanceof Error ? failure.message : 'Could not confirm the update. Reload before retrying.');
    } finally {
      if (generation.current === request) {
        pending.current = false;
        setSaving(false);
      }
    }
  };

  const save = () => {
    if (!form || !schedule) return;
    try {
      const block = makeBlock(form);
      void apply(() => sync.savePrivateBlock(block, schedule.revision));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Check the block details.');
    }
  };
  const remove = (block: PrivateBusyBlock) => {
    if (!schedule) return;
    Alert.alert('Delete private busy block?', 'This immediately updates the busy/free availability you share.',
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Delete', style: 'destructive', onPress: () => {
        void apply(() => sync.deletePrivateBlock(block.id, schedule.revision));
      } }]);
  };
  const text = [styles.text, isDark && styles.light];
  const picker = (label: string, value: Date, mode: 'date' | 'time', onChange: (date: Date) => void) => (
    <View style={styles.field}>
      <Text style={text}>{label}</Text>
      <DateTimePicker value={value} mode={mode} isDark={isDark} onChange={onChange} />
    </View>
  );
  return (
    <ScrollView style={[styles.container, isDark && styles.dark, { paddingTop: insets.top }]}
      contentContainerStyle={{ padding: 24, paddingBottom: insets.bottom + 32 }}>
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => router.back()}>
        <Text style={styles.link}>Back</Text>
      </Pressable>
      <Text accessibilityRole="header" style={[styles.heading, isDark && styles.light]}>Private Busy Blocks</Text>
      <Text style={text}>
        Block time without creating phone-calendar events. Your labels and schedules are private;
        authorized contacts see only busy intervals. Saving or deleting republishes availability.
      </Text>
      {!blocksEnabled ? <Text style={text}>Private busy blocks are not enabled in this build.</Text>
        : !user?.emailVerified ? <Pressable accessibilityRole="button" style={styles.button} onPress={() => router.push('/account')}>
          <Text style={styles.link}>Verify email before publishing</Text>
        </Pressable> : null}
      {loading && <ActivityIndicator color="#0891b2" />}
      {error && <View>
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
        <Pressable accessibilityRole="button" disabled={saving} style={styles.button} onPress={() => setReload((value) => value + 1)}>
          <Text style={styles.link}>Reload Blocks</Text>
        </Pressable>
      </View>}
      {message && <Text accessibilityRole="alert" style={text}>{message}</Text>}
      {schedule && !form && <>
        <Pressable accessibilityRole="button" disabled={saving} style={styles.button}
          onPress={() => service && setForm(newForm(service.newPrivateBlockId()))}>
          <Text style={styles.link}>Add Busy Block</Text>
        </Pressable>
        {schedule.blocks.length === 0 && <Text style={text}>No private busy blocks yet.</Text>}
        {schedule.blocks.map((block) => <View key={block.id} style={[styles.card, isDark && styles.cardDark]}>
          <Text style={[styles.title, isDark && styles.light]}>{block.label || 'Busy block'}</Text>
          <Text style={text}>{describe(block)}</Text>
          <View style={styles.row}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${block.label || 'busy block'}`}
              disabled={saving} style={styles.button} onPress={() => {
                try { setForm(editForm(block)); }
                catch (failure) {
                  setError(failure instanceof Error ? failure.message : 'Could not edit this block.');
                }
              }}>
              <Text style={styles.link}>Edit</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={`Delete ${block.label || 'busy block'}`}
              disabled={saving} style={styles.button} onPress={() => remove(block)}>
              <Text style={styles.error}>Delete</Text>
            </Pressable>
          </View>
        </View>)}
      </>}
      {form && schedule && <>
        <Text accessibilityRole="header" style={[styles.title, isDark && styles.light]}>Block Details</Text>
        <Text style={text}>Label (optional and private)</Text>
        <TextInput accessibilityLabel="Private label" maxLength={100} value={form.label}
          onChangeText={(label) => update({ label })} style={[styles.input, isDark && styles.cardDark, isDark && styles.light]} />
        <View style={styles.row}>
          {(['once', 'weekly'] as const).map((kind) => <Pressable key={kind} accessibilityRole="radio"
            accessibilityState={{ checked: form.kind === kind }} style={styles.button} onPress={() => update({ kind })}>
            <Text style={styles.link}>{form.kind === kind ? '[x] ' : '[ ] '}{kind === 'once' ? 'One time' : 'Repeating'}</Text>
          </Pressable>)}
        </View>
        {picker(form.kind === 'once' ? 'Start date' : 'Repeat starting', form.start, 'date', (start) => update({ start }))}
        {form.kind === 'once'
          ? picker('Start time', form.start, 'time', (start) => update({ start }))
          : picker('Start time', form.startTime, 'time', (startTime) => update({ startTime }))}
        {form.kind === 'once' && picker('End date', form.end, 'date', (end) => update({ end }))}
        {form.kind === 'once'
          ? picker('End time', form.end, 'time', (end) => update({ end }))
          : picker('End time', form.endTime, 'time', (endTime) => update({ endTime }))}
        {form.kind === 'weekly' && <>
          <Text style={text}>Repeat on</Text>
          <View style={styles.days}>
            {weekdays.map(({ day, label }) => <Pressable key={day} accessibilityRole="checkbox"
              accessibilityLabel={label} accessibilityState={{ checked: form.weekdays.includes(day) }}
              style={[styles.day, form.weekdays.includes(day) && styles.selectedDay]}
              onPress={() => update({ weekdays: form.weekdays.includes(day)
                ? form.weekdays.filter((item) => item !== day) : [...form.weekdays, day].sort() })}>
              <Text style={form.weekdays.includes(day) ? styles.selectedDayText : text}>{label}</Text>
            </Pressable>)}
          </View>
          <Text style={text}>Ends next day when the end time is not later than the start time. Equal times block 24 hours.</Text>
          <Text style={text}>Time zone: {form.timeZone ?? 'Unavailable; set a time zone in phone settings'}</Text>
          <View style={styles.row}>
            <Text style={text}>Set a repeat end date</Text>
            <Switch accessibilityLabel="Set repeat end date" value={form.hasEndDate}
              onValueChange={(hasEndDate) => update({ hasEndDate })} />
          </View>
          {form.hasEndDate && picker('Repeat through', form.until, 'date', (until) => update({ until }))}
        </>}
        <View style={styles.row}>
          <Pressable accessibilityRole="button" disabled={saving} style={styles.button} onPress={save}>
            <Text style={styles.link}>{saving ? 'Saving...' : 'Save and Publish'}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={saving} style={styles.button} onPress={() => { setForm(null); setError(null); }}>
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
        </View>
      </>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  dark: { backgroundColor: '#0f172a' },
  text: { color: '#334155', lineHeight: 22, marginVertical: 8 },
  light: { color: '#f8fafc' },
  heading: { color: '#0f172a', fontSize: 24, fontFamily: 'Inter_700Bold', marginVertical: 16 },
  title: { color: '#0f172a', fontSize: 18, fontFamily: 'Inter_600SemiBold', marginVertical: 10 },
  button: { paddingVertical: 12, paddingRight: 20 },
  link: { color: '#0891b2', fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  error: { color: '#dc2626', lineHeight: 22 },
  card: { backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderWidth: 1, borderRadius: 12, padding: 16, marginVertical: 8 },
  cardDark: { backgroundColor: '#1e293b', borderColor: '#334155' },
  field: { marginVertical: 4 },
  input: { borderWidth: 1, borderColor: '#cbd5e1', borderRadius: 10, padding: 12, color: '#0f172a' },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  day: { borderColor: '#94a3b8', borderWidth: 1, borderRadius: 8, padding: 8 },
  selectedDay: { backgroundColor: '#0891b2', borderColor: '#0891b2' },
  selectedDayText: { color: '#ffffff' },
});
