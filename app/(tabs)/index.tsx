import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  Calendar,
  ChevronRight,
  Mail,
  Plus,
  Share2,
  Users,
  Clock,
} from 'lucide-react-native';
import { usePendingInvitations } from '@/context/PendingInvitationsContext';
import { useTheme } from '@/context/ThemeContext';
import { privateBusyBlocksEnabled } from '@/services/AvailabilityService';

export default function DashboardScreen() {
  const router = useRouter();
  const { isDark } = useTheme();
  const { count, failed } = usePendingInvitations();
  const invitationDescription = failed
    ? 'Invitation count unavailable'
    : count === undefined
      ? 'View and respond to invitations'
      : count === 0
        ? 'No invitations awaiting response'
        : `${count} ${count === 1 ? 'invitation' : 'invitations'} awaiting response`;

  const actions = [
    {
      label: 'View Calendar',
      description: 'See your schedule',
      icon: Calendar,
      onPress: () => router.navigate('/(tabs)/calendar'),
    },
    {
      label: 'Invitations',
      description: invitationDescription,
      icon: Mail,
      onPress: () => router.navigate('/(tabs)/invitations'),
    },
    {
      label: 'Contacts and Availability',
      description: 'Find contacts and view shared availability',
      icon: Users,
      onPress: () => router.navigate('/(tabs)/contacts'),
    },
    {
      label: 'Calendar Sharing',
      description: 'Choose who can see your availability',
      icon: Share2,
      onPress: () => router.push('/sharing'),
    },
    ...(privateBusyBlocksEnabled()
      ? [{
          label: 'Private Busy Blocks',
          description: 'Block time without adding calendar events',
          icon: Clock,
          onPress: () => router.push('/busy-blocks'),
        }]
      : []),
  ];

  return (
    <ScrollView
      style={[styles.container, isDark && styles.containerDark]}
      contentContainerStyle={styles.content}
    >
      <Text style={[styles.heading, isDark && styles.textLight]}>
        Welcome to Spackl
      </Text>
      <Text style={[styles.intro, isDark && styles.mutedDark]}>
        Find time together while keeping your calendar details private.
      </Text>
      <Pressable
        accessibilityRole="button"
        style={styles.create}
        onPress={() =>
          router.push({
            pathname: '/calendar/event',
            params: { id: '', calendarId: '', selectedDate: '' },
          })
        }
      >
        <Plus size={22} color="#ffffff" />
        <Text style={styles.createText}>Create Event</Text>
      </Pressable>
      {actions.map(({ label, description, icon: Icon, onPress }) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          accessibilityLabel={`${label}, ${description}`}
          style={[styles.card, isDark && styles.cardDark]}
          onPress={onPress}
        >
          <View style={[styles.icon, isDark && styles.iconDark]}>
            <Icon size={22} color={isDark ? '#67e8f9' : '#0891b2'} />
          </View>
          <View style={styles.cardText}>
            <Text style={[styles.title, isDark && styles.textLight]}>
              {label}
            </Text>
            <Text style={[styles.description, isDark && styles.mutedDark]}>
              {description}
            </Text>
          </View>
          <ChevronRight size={20} color={isDark ? '#94a3b8' : '#64748b'} />
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  containerDark: { backgroundColor: '#0f172a' },
  content: { padding: 20, paddingBottom: 32 },
  heading: { color: '#0f172a', fontFamily: 'Inter_700Bold', fontSize: 24 },
  intro: {
    color: '#64748b',
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    lineHeight: 22,
    marginTop: 8,
    marginBottom: 22,
  },
  create: {
    backgroundColor: '#0891b2',
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 16,
    marginBottom: 16,
  },
  createText: {
    color: '#ffffff',
    fontFamily: 'Inter_600SemiBold',
    fontSize: 16,
  },
  card: {
    backgroundColor: '#ffffff',
    borderColor: '#e2e8f0',
    borderWidth: 1,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    marginBottom: 12,
  },
  cardDark: { backgroundColor: '#1e293b', borderColor: '#334155' },
  icon: { backgroundColor: '#ecfeff', borderRadius: 10, padding: 10 },
  iconDark: { backgroundColor: '#164e63' },
  cardText: { flex: 1, marginHorizontal: 14 },
  title: { color: '#0f172a', fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  description: {
    color: '#64748b',
    fontFamily: 'Inter_400Regular',
    fontSize: 13,
    lineHeight: 19,
    marginTop: 3,
  },
  textLight: { color: '#f8fafc' },
  mutedDark: { color: '#cbd5e1' },
});
