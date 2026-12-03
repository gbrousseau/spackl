import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { useRoute, type RouteProp } from 'expo-router/react-navigation';
import { Calendar as CalendarIcon, MapPin, Users, CheckCircle, Clock, XCircle } from 'lucide-react-native';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { InvitationService } from '@/services/InvitationService';
import { EventInvitation, InvitationStatus } from '@/types/calendar';
import { useSync } from '@/context/SyncContext';

type InvitationRoute = RouteProp<
  { 'invitation/[id]': { id?: string | string[] } },
  'invitation/[id]'
>;

export default function InvitationDetailsScreen() {
  // Document IDs contain literal percent escapes; the local-search hook decodes them again.
  const { params } = useRoute<InvitationRoute>();
  const id = params?.id;
  const router = useRouter();
  const { isDark } = useTheme();
  const { user } = useAuth();
  const currentUid = useRef(user?.uid);
  currentUid.current = user?.uid;
  const { revision, syncNow } = useSync();
  const [invitation, setInvitation] = useState<EventInvitation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const service = useMemo(() => user ? new InvitationService(user) : null, [user]);
  const requestId = useRef(0);
  const loadInvitation = useCallback(async () => {
    const request = ++requestId.current;
    try {
      setLoading(true);
      setError(null);
      setInvitation(null);
      if (!service || typeof id !== 'string' || !id) throw new Error('Invitation not found');
      const loaded = await service.get(id);
      if (request === requestId.current) {
        setInvitation(loaded);
        if (!loaded) setError('Invitation not found');
      }
    } catch (err) {
      console.error('Error loading invitation:', err);
      if (request === requestId.current) setError('Failed to load invitation details');
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [id, service]);

  useEffect(() => {
    loadInvitation();
    return () => { requestId.current++; };
  }, [loadInvitation, revision]);

  const updateStatus = async (newStatus: InvitationStatus) => {
    try {
      setUpdatingStatus(true);
      setError(null);
      if (!service || !invitation) throw new Error('Invitation not found');
      await service.respond(invitation.id, newStatus, () => {
        if (currentUid.current !== user?.uid) throw new Error('Your account changed. Please retry.');
      });
      setInvitation({ ...invitation, status: newStatus });
      void syncNow();
    } catch (err) {
      console.error('Error updating status:', err);
      setError(err instanceof Error ? err.message : 'Failed to update status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.container, isDark && styles.containerDark]}>
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#0891b2" />
          <Text style={[styles.loadingText, isDark && styles.textLight]}>Loading invitation...</Text>
        </View>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.container, isDark && styles.containerDark]}>
        <View style={[styles.centerContainer, isDark && styles.centerContainerDark]}>
          <XCircle size={48} color={isDark ? '#ef4444' : '#dc2626'} />
          <Text style={[styles.errorText, isDark && styles.textLight]}>{error}</Text>
          <Pressable
            style={[styles.retryButton, isDark && styles.retryButtonDark]}
            onPress={loadInvitation}
          >
            <Text style={[styles.retryButtonText, isDark && styles.textLight]}>Retry</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (!invitation) {
    return (
      <View style={[styles.container, isDark && styles.containerDark]}>
        <View style={[styles.centerContainer, isDark && styles.centerContainerDark]}>
          <XCircle size={48} color={isDark ? '#ef4444' : '#dc2626'} />
          <Text style={[styles.errorText, isDark && styles.textLight]}>Invitation not found</Text>
          <Pressable
            style={[styles.retryButton, isDark && styles.retryButtonDark]}
            onPress={() => router.back()}
          >
            <Text style={[styles.retryButtonText, isDark && styles.textLight]}>Go Back</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, isDark && styles.containerDark]}>
      <View style={styles.content}>
        <Text style={[styles.title, isDark && styles.textLight]}>{invitation.title}</Text>
        
        {invitation.notes && (
          <Text style={[styles.description, isDark && styles.textMuted]}>
            {invitation.notes}
          </Text>
        )}

        <View style={styles.detailsContainer}>
          <View style={styles.detailRow}>
            <CalendarIcon size={20} color={isDark ? '#94a3b8' : '#64748b'} />
            <Text style={[styles.detailText, isDark && styles.textMuted]}>
              {invitation.startDate.toLocaleDateString()} at {invitation.startDate.toLocaleTimeString()}
            </Text>
          </View>

          {invitation.location && (
            <View style={styles.detailRow}>
              <MapPin size={20} color={isDark ? '#94a3b8' : '#64748b'} />
              <Text style={[styles.detailText, isDark && styles.textMuted]}>
                {invitation.location}
              </Text>
            </View>
          )}

          <View style={styles.detailRow}>
            <Users size={20} color={isDark ? '#94a3b8' : '#64748b'} />
            <Text style={[styles.detailText, isDark && styles.textMuted]}>
              Organized by: {invitation.organizer.name}
            </Text>
          </View>
        </View>

        <View style={styles.statusContainer}>
          <Text style={[styles.statusTitle, isDark && styles.textLight]}>Your Response</Text>
          {invitation.eventStatus === 'cancelled' && (
            <Text style={styles.errorText}>This event has been cancelled.</Text>
          )}
          <View style={styles.statusButtons}>
            <Pressable
              style={[
                styles.statusButton,
                invitation.status === 'going' && styles.statusButtonActive,
                isDark && styles.statusButtonDark,
              ]}
              onPress={() => updateStatus('going')}
              disabled={updatingStatus || invitation.eventStatus === 'cancelled'}
            >
              <CheckCircle size={20} color={invitation.status === 'going' ? '#ffffff' : '#10b981'} />
              <Text
                style={[
                  styles.statusButtonText,
                  invitation.status === 'going' && styles.statusButtonTextActive,
                  isDark && styles.textLight,
                ]}
              >
                Going
              </Text>
            </Pressable>

            <Pressable
              style={[
                styles.statusButton,
                invitation.status === 'interested' && styles.statusButtonActive,
                isDark && styles.statusButtonDark,
              ]}
              onPress={() => updateStatus('interested')}
              disabled={updatingStatus || invitation.eventStatus === 'cancelled'}
            >
              <Clock size={20} color={invitation.status === 'interested' ? '#ffffff' : '#f59e0b'} />
              <Text
                style={[
                  styles.statusButtonText,
                  invitation.status === 'interested' && styles.statusButtonTextActive,
                  isDark && styles.textLight,
                ]}
              >
                Interested
              </Text>
            </Pressable>

            <Pressable
              style={[
                styles.statusButton,
                invitation.status === 'not_interested' && styles.statusButtonActive,
                isDark && styles.statusButtonDark,
              ]}
              onPress={() => updateStatus('not_interested')}
              disabled={updatingStatus || invitation.eventStatus === 'cancelled'}
            >
              <XCircle size={20} color={invitation.status === 'not_interested' ? '#ffffff' : '#ef4444'} />
              <Text
                style={[
                  styles.statusButtonText,
                  invitation.status === 'not_interested' && styles.statusButtonTextActive,
                  isDark && styles.textLight,
                ]}
              >
                Not Going
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
  },
  containerDark: {
    backgroundColor: '#0f172a',
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  centerContainerDark: {
    backgroundColor: '#0f172a',
  },
  content: {
    flex: 1,
    padding: 16,
  },
  title: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 24,
    color: '#0f172a',
    marginBottom: 8,
  },
  description: {
    fontFamily: 'Inter_400Regular',
    fontSize: 16,
    color: '#64748b',
    marginBottom: 24,
  },
  detailsContainer: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 24,
    shadowColor: '#000',
    shadowOffset: {
      width: 0,
      height: 2,
    },
    shadowOpacity: 0.05,
    shadowRadius: 3.84,
    elevation: 5,
  },
  detailsContainerDark: {
    backgroundColor: '#1e293b',
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  detailText: {
    fontFamily: 'Inter_400Regular',
    fontSize: 16,
    color: '#64748b',
    marginLeft: 12,
  },
  statusContainer: {
    marginTop: 'auto',
  },
  statusTitle: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 18,
    color: '#0f172a',
    marginBottom: 16,
  },
  statusButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  statusButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: '#f1f5f9',
  },
  statusButtonDark: {
    backgroundColor: '#1e293b',
  },
  statusButtonActive: {
    backgroundColor: '#0891b2',
  },
  statusButtonText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 16,
    color: '#0f172a',
    marginLeft: 8,
  },
  statusButtonTextActive: {
    color: '#ffffff',
  },
  loadingText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 16,
    color: '#0f172a',
    marginTop: 12,
  },
  errorText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 18,
    color: '#ef4444',
    textAlign: 'center',
    marginTop: 16,
    marginBottom: 24,
  },
  retryButton: {
    paddingVertical: 12,
    paddingHorizontal: 24,
    backgroundColor: '#f1f5f9',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  retryButtonDark: {
    backgroundColor: '#1e293b',
    borderColor: '#334155',
  },
  retryButtonText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 16,
    color: '#0891b2',
  },
  textLight: {
    color: '#f8fafc',
  },
  textMuted: {
    color: '#94a3b8',
  },
}); 