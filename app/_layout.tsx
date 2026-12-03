import React, { useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { View, Text, Pressable, ActivityIndicator, StyleSheet as RNStyleSheet } from 'react-native';
import { useFrameworkReady } from '@/hooks/useFrameworkReady';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { ThemeProvider } from '@/context/ThemeContext';
import { CalendarProvider } from '@/context/CalendarContext';
import { NotificationProvider } from '@/context/NotificationContext';
import { GroupProvider } from '@/context/GroupContext';
import { ContactsProvider } from '@/context/ContactsContext';
import { AuthProvider } from '@/context/AuthContext';
import { useAuth } from '@/context/AuthContext';
import { usePathname } from 'expo-router';
import { getRedirectTarget } from '@/lib/routeRedirect';
import { SyncProvider, useSync } from '@/context/SyncContext';
import { NotificationLinkHandler } from '@/components/NotificationLinkHandler';

type RootErrorBoundaryState = {
  hasError: boolean;
  message?: string;
};

class RootErrorBoundary extends React.Component<
  React.PropsWithChildren,
  RootErrorBoundaryState
> {
  state: RootErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(error: Error): RootErrorBoundaryState {
    return { hasError: true, message: error.message };
  }

  componentDidCatch(error: Error) {
    console.error('Root error boundary caught an error:', error);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: undefined });
  };

  render() {
    if (this.state.hasError) {
      return (
        <View style={errorStyles.container}>
          <Text style={errorStyles.title}>Something went wrong</Text>
          <Text style={errorStyles.body}>
            {this.state.message || 'An unexpected error occurred.'}
          </Text>
          <Pressable style={errorStyles.button} onPress={this.handleRetry}>
            <Text style={errorStyles.buttonText}>Try again</Text>
          </Pressable>
        </View>
      );
    }

    return this.props.children;
  }
}

const errorStyles = RNStyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#020617',
    padding: 24,
  },
  title: {
    fontSize: 24,
    fontFamily: 'Inter_700Bold',
    color: '#f8fafc',
    marginBottom: 12,
    textAlign: 'center',
  },
  body: {
    fontSize: 15,
    fontFamily: 'Inter_400Regular',
    color: '#cbd5e1',
    textAlign: 'center',
    marginBottom: 18,
  },
  button: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 10,
    backgroundColor: '#0891b2',
  },
  buttonText: {
    color: '#f8fafc',
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
});


function RootLayoutNav() {
  const segments = useSegments();
  const router = useRouter();
  const pathname = usePathname();
  const { user, initializing, error, clearError } = useAuth();
  const sync = useSync();
  const firstSegment = segments[0];

  useEffect(() => {
    const target = getRedirectTarget(user, firstSegment, pathname, initializing);
    if (target) router.replace(target);
  }, [user, initializing, firstSegment, pathname, router]);

  return (
    <>
      <Stack 
        screenOptions={{ 
          headerShown: false,
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen 
          name="(auth)" 
          options={{ 
            headerShown: false,
          }} 
        />
        <Stack.Screen 
          name="(tabs)" 
          options={{ 
            headerShown: false,
          }} 
        />
      </Stack>
      {user && error && (
        <View accessibilityRole="alert" style={{ backgroundColor: '#fef2f2', padding: 16 }}>
          <Text style={{ color: '#991b1b' }}>{error}</Text>
          <Pressable onPress={clearError} accessibilityRole="button">
            <Text style={{ color: '#991b1b', marginTop: 8 }}>Dismiss</Text>
          </Pressable>
        </View>
      )}
      {user && sync.error && (
        <View accessibilityRole="alert" style={{ backgroundColor: '#fef2f2', padding: 16 }}>
          <Text style={{ color: '#991b1b' }}>Calendar sync pending: {sync.error}</Text>
          <Pressable disabled={sync.syncing} onPress={() => { void sync.syncNow(); }} accessibilityRole="button">
            <Text style={{ color: '#991b1b', marginTop: 8 }}>Retry Calendar Sync</Text>
          </Pressable>
        </View>
      )}
      {initializing && (
        <View style={[RNStyleSheet.absoluteFill, errorStyles.container]}>
          <ActivityIndicator size="large" color="#0891b2" />
          <Text style={errorStyles.body}>Restoring your session...</Text>
        </View>
      )}
      <StatusBar style="auto" />
      <NotificationLinkHandler />
    </>
  );
}

export default function RootLayout() {
  useFrameworkReady();

  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
  });

  if (!fontsLoaded) {
    return null;
  }

  return (
    <ThemeProvider>
      <AuthProvider>
        <NotificationProvider>
          <ContactsProvider>
            <CalendarProvider>
              <GroupProvider>
                <RootErrorBoundary>
                  <SyncProvider>
                    <RootLayoutNav />
                  </SyncProvider>
                </RootErrorBoundary>
              </GroupProvider>
            </CalendarProvider>
          </ContactsProvider>
        </NotificationProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}