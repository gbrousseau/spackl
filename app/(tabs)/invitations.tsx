import React, { useState, useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Platform } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { format } from 'date-fns';
import { Calendar, CheckCircle, XCircle, Clock, ChevronRight, Users } from 'lucide-react-native';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { InvitationService } from '@/services/InvitationService';
import { EventInvitation } from '@/types/calendar';
import { useSync } from '@/context/SyncContext';

interface GroupedInvitations {
  pending: EventInvitation[];
  going: EventInvitation[];
  interested: EventInvitation[];
  not_interested: EventInvitation[];
}

export default function InvitationsScreen() {
  const router = useRouter();
  const { isDark } = useTheme();
  const { user, identityRevision } = useAuth();
  const { revision } = useSync();
  const [invitations, setInvitations] = useState<GroupedInvitations>({
    pending: [],
    going: [],
    interested: [],
    not_interested: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const service = useMemo(() => user ? new InvitationService(user) : null, [user, identityRevision]);

  useFocusEffect(useCallback(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setInvitations({ pending: [], going: [], interested: [], not_interested: [] });
    const load = async () => {
      try {
        const received = service ? await service.list() : [];
        const grouped: GroupedInvitations = { pending: [], going: [], interested: [], not_interested: [] };
        received.forEach(invitation => grouped[invitation.status].push(invitation));
        if (active) setInvitations(grouped);
      } catch (error) {
        console.error('Error loading invitations:', error);
        if (active) setError('Failed to load invitations');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => { active = false; };
  }, [service, reload, revision]));

  const viewInvitationDetails = (invitation: EventInvitation) => {
    router.push({
      pathname: '/invitation/[id]',
      params: { id: invitation.id }
    });
  };

  const renderInvitationCard = (invitation: EventInvitation) => (
    <Pressable
      key={invitation.id}
      testID="invitation-card"
      style={[styles.invitationCard, isDark && styles.invitationCardDark]}
      onPress={() => viewInvitationDetails(invitation)}
    >
      <View style={styles.invitationHeader}>
        <Text style={[styles.invitationTitle, isDark && styles.textLight]}>
          {invitation.title}
        </Text>
        <View style={styles.statusContainer}>
          {invitation.status === 'going' && (
            <CheckCircle size={16} color="#10b981" />
          )}
          {invitation.status === 'not_interested' && (
            <XCircle size={16} color="#ef4444" />
          )}
          {invitation.status === 'interested' && (
            <Clock size={16} color="#f59e0b" />
          )}
          {invitation.status === 'pending' && (
            <Clock size={16} color="#64748b" />
          )}
        </View>
      </View>

      <View style={styles.invitationDetails}>
        <View style={styles.detailRow}>
          <Calendar size={16} color={isDark ? '#94a3b8' : '#64748b'} />
          <Text style={[styles.detailText, isDark && styles.textMuted]}>
            {format(invitation.startDate, 'MMM d, yyyy h:mm a')}
          </Text>
        </View>
        
        {invitation.location && (
          <View style={styles.detailRow}>
            <Users size={16} color={isDark ? '#94a3b8' : '#64748b'} />
            <Text style={[styles.detailText, isDark && styles.textMuted]}>
              {invitation.location}
            </Text>
          </View>
        )}
      </View>

      <View style={styles.invitationFooter}>
        <Text style={[styles.organizerText, isDark && styles.textMuted]}>
          {invitation.eventStatus === 'cancelled' ? 'Cancelled' : `From: ${invitation.organizer.name}`}
        </Text>
        <ChevronRight size={20} color={isDark ? '#94a3b8' : '#64748b'} />
      </View>
    </Pressable>
  );

  const renderInvitationSection = (title: string, invitations: EventInvitation[]) => {
    if (invitations.length === 0) return null;

    return (
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, isDark && styles.textLight]}>
          {title} ({invitations.length})
        </Text>
        {invitations.map(renderInvitationCard)}
      </View>
    );
  };

  const renderEmptyState = () => (
    <View style={styles.emptyState}>
      <Calendar testID="empty-state-icon" size={48} color={isDark ? '#94a3b8' : '#64748b'} />
      <Text style={[styles.emptyStateText, isDark && styles.textMuted]}>
        You have no event invitations yet
      </Text>
    </View>
  );

  if (loading) {
    return (
      <View style={[styles.container, isDark && styles.containerDark]}>
        <View style={styles.centerContainer}>
          <ActivityIndicator testID="loading-indicator" size="large" color="#0891b2" />
          <Text style={[styles.loadingText, isDark && styles.textLight]}>Loading invitations...</Text>
        </View>
      </View>
    );
  }

  const totalInvitations = Object.values(invitations).reduce((sum, arr) => sum + arr.length, 0);

  return (
    <View style={[styles.container, isDark && styles.containerDark]}>
      <View style={styles.header}>
        <Text style={[styles.title, isDark && styles.textLight]}>Invitations</Text>
        <Text style={[styles.subtitle, isDark && styles.textMuted]}>
          {totalInvitations === 0 
            ? 'You have no invitations' 
            : `${totalInvitations} invitation${totalInvitations === 1 ? '' : 's'}`}
        </Text>
      </View>

      {error && (
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => setReload(value => value + 1)}>
            <Text>Retry</Text>
          </Pressable>
        </View>
      )}
      {user?.email && !user.emailVerified && !user.phoneNumber && (
        <Text style={[styles.subtitle, isDark && styles.textMuted]}>
          Email invitations require a verified email address. Contact verification is the next setup step.
        </Text>
      )}

      <ScrollView style={styles.content}>
        {loading ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator testID="loading-indicator" size="large" color="#0891b2" />
            <Text style={[styles.loadingText, isDark && styles.textLight]}>Loading invitations...</Text>
          </View>
        ) : totalInvitations === 0 ? (
          renderEmptyState()
        ) : (
          <>
            {renderInvitationSection('Unread', invitations.pending)}
            {renderInvitationSection('Going', invitations.going)}
            {renderInvitationSection('Interested', invitations.interested)}
            {renderInvitationSection('Not Going', invitations.not_interested)}
          </>
        )}
      </ScrollView>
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
    backgroundColor: '#f8fafc',
  },
  header: {
    padding: 20,
    backgroundColor: '#ffffff',
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  headerDark: {
    backgroundColor: '#1e293b',
    borderBottomColor: '#334155',
  },
  title: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 24,
    color: '#0f172a',
    marginBottom: 4,
  },
  subtitle: {
    fontFamily: 'Inter_400Regular',
    fontSize: 16,
    color: '#64748b',
  },
  content: {
    flex: 1,
    padding: 16,
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 18,
    color: '#0f172a',
    marginBottom: 12,
  },
  errorContainer: {
    backgroundColor: '#fee2e2',
    padding: 16,
    margin: 16,
    borderRadius: 12,
  },
  errorText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 14,
    color: '#ef4444',
  },
  loadingText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 16,
    color: '#0f172a',
    marginTop: 12,
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    marginTop: 40,
  },
  emptyStateText: {
    fontFamily: 'Inter_400Regular',
    fontSize: 16,
    color: '#64748b',
    marginTop: 16,
    textAlign: 'center',
  },
  invitationCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    ...Platform.select({
      ios: {
        shadowColor: '#000',
        shadowOffset: {
          width: 0,
          height: 2,
        },
        shadowOpacity: 0.05,
        shadowRadius: 3.84,
      },
      android: {
        elevation: 5,
      },
      web: {
        boxShadow: '0 2px 4px rgba(0, 0, 0, 0.05)',
      },
    }),
  },
  invitationCardDark: {
    backgroundColor: '#1e293b',
  },
  invitationHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  invitationTitle: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 18,
    color: '#0f172a',
    flex: 1,
  },
  statusContainer: {
    marginLeft: 8,
  },
  invitationDetails: {
    marginBottom: 12,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  detailText: {
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    color: '#64748b',
    marginLeft: 8,
  },
  invitationFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 12,
  },
  organizerText: {
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    color: '#64748b',
  },
  textLight: {
    color: '#f8fafc',
  },
  textMuted: {
    color: '#94a3b8',
  },
}); 