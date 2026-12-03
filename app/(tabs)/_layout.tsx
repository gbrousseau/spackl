import { useEffect, useMemo, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Tabs } from 'expo-router';
import { Calendar, House, Users, Settings, Mail } from 'lucide-react-native';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { InvitationService } from '@/services/InvitationService';
import { PendingInvitationsContext } from '@/context/PendingInvitationsContext';

export default function TabLayout() {
  const { isDark } = useTheme();
  const { user, identityRevision } = useAuth();
  const service = useMemo(
    () => (user ? new InvitationService(user) : null),
    [user, identityRevision],
  );
  const [pending, setPending] = useState<{
    service: InvitationService;
    count?: number;
    failed: boolean;
  } | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    setPending(null);
    if (!service) return;
    let active = true;
    const unsubscribe = service.subscribePendingCount(
      (count) => {
        if (active) setPending({ service, count, failed: false });
      },
      (error) => {
        if (!active) return;
        console.error('Invitation count could not be loaded:', error);
        setPending({ service, failed: true });
      },
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [service, retry]);
  const status = pending?.service === service ? pending : null;
  const count = status?.count;
  const badge = status?.failed ? '!' : count ? count : undefined;

  return (
    <PendingInvitationsContext.Provider
      value={{ count, failed: status?.failed ?? false }}
    >
      <View style={{ flex: 1 }}>
        <Tabs
          screenOptions={{
            tabBarStyle: {
              backgroundColor: isDark ? '#1e293b' : '#ffffff',
              borderTopColor: isDark ? '#334155' : '#e5e5e5',
            },
            tabBarActiveTintColor: '#0891b2',
            tabBarInactiveTintColor: isDark ? '#94a3b8' : '#64748b',
            headerShown: true,
            headerStyle: {
              backgroundColor: isDark ? '#1e293b' : '#ffffff',
            },
            headerShadowVisible: false,
            headerTitleStyle: {
              color: isDark ? '#f8fafc' : '#0f172a',
            },
          }}
        >
          <Tabs.Screen
            name="index"
            options={{
              title: 'Home',
              tabBarIcon: ({ color, size }) => (
                <House size={size} color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="calendar"
            options={{
              title: 'Calendar',
              headerShown: false,
              tabBarIcon: ({ color, size }) => (
                <Calendar size={size} color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="invitations"
            options={{
              title: 'Invitations',
              tabBarBadge: badge,
              tabBarAccessibilityLabel: status?.failed
                ? 'Invitations, count unavailable'
                : count
                  ? `Invitations, ${count} awaiting response`
                  : 'Invitations',
              tabBarIcon: ({ color, size }) => (
                <Mail size={size} color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="contacts"
            options={{
              title: 'Contacts',
              tabBarIcon: ({ color, size }) => (
                <Users size={size} color={color} />
              ),
            }}
          />
          <Tabs.Screen
            name="settings"
            options={{
              title: 'Settings',
              tabBarIcon: ({ color, size }) => (
                <Settings size={size} color={color} />
              ),
            }}
          />
          <Tabs.Screen name="create" options={{ href: null }} />
          <Tabs.Screen name="home" options={{ href: null }} />
        </Tabs>
        {status?.failed && (
          <View
            accessibilityRole="alert"
            style={{ backgroundColor: '#fef2f2', padding: 12 }}
          >
            <Text style={{ color: '#991b1b' }}>
              Unable to check invitations awaiting your response.
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setRetry((value) => value + 1)}
            >
              <Text style={{ color: '#991b1b', marginTop: 8 }}>
                Retry Invitation Count
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    </PendingInvitationsContext.Provider>
  );
}
