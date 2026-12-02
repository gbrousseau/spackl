import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { IdentityService } from '@/services/IdentityService';

export default function AccountScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { isDark } = useTheme();
  const { user, refreshIdentity, sendVerificationEmail } = useAuth();
  const [verified, setVerified] = useState(false);
  const [discoverable, setDiscoverable] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState(0);
  const generation = useRef(0);
  const actions = useRef({ refreshIdentity, sendVerificationEmail });
  actions.current = { refreshIdentity, sendVerificationEmail };
  const userId = user?.uid;

  useFocusEffect(useCallback(() => {
    let active = true;
    const check = async () => {
      const request = ++generation.current;
      setBusy(true);
      setError(null);
      setDiscoverable(null);
      try {
        const current = await actions.current.refreshIdentity();
        if (!active || generation.current !== request) return;
        setVerified(current.emailVerified);
        if (current.emailVerified) {
          const enabled = await new IdentityService(current).isDiscoverable();
          if (active && generation.current === request) setDiscoverable(enabled);
        }
      } catch (error) {
        console.error('Error checking account verification:', error);
        if (active && generation.current === request)
          setError(error instanceof Error ? error.message : 'Could not check your account.');
      } finally {
        if (active && generation.current === request) setBusy(false);
      }
    };
    setVerified(false);
    setMessage(null);
    setSentAt(0);
    void check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => {
      active = false;
      generation.current++;
      subscription.remove();
    };
  }, [userId]));

  const perform = async (operation: (update: (change: () => void) => void) => Promise<string>) => {
    const request = ++generation.current;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await operation((change) => {
        if (generation.current === request) change();
      });
      if (generation.current === request) setMessage(result);
    } catch (error) {
      console.error('Error updating account verification:', error);
      if (generation.current === request)
        setError(error instanceof Error ? error.message : 'Could not update your account.');
    } finally {
      if (generation.current === request) setBusy(false);
    }
  };
  const text = [styles.text, isDark && styles.textLight];
  return (
    <ScrollView style={[
      styles.container, isDark && styles.containerDark,
      { paddingTop: insets.top },
    ]} contentContainerStyle={{ padding: 24, paddingBottom: insets.bottom + 32 }}>
      <Pressable accessibilityRole="button" onPress={() => router.back()} style={styles.button}>
        <Text style={styles.link}>Back</Text>
      </Pressable>
      <Text accessibilityRole="header" style={[styles.title, isDark && styles.textLight]}>
        Email Verification & Contact Discovery
      </Text>
      <Text style={text}>{user?.email || 'No email address on this account.'}</Text>
      {busy && <ActivityIndicator accessibilityLabel="Checking account" color="#0891b2" />}
      {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
      {message && <Text accessibilityRole="alert" style={text}>{message}</Text>}
      <Text style={text}>{verified ? 'Email verified' : 'Email not yet verified'}</Text>
      {!verified && (
        <Pressable
          accessibilityRole="button"
          disabled={busy || !user?.email}
          style={styles.button}
          onPress={() => {
            void perform(async (update) => {
              if (Date.now() - sentAt < 60000)
                throw new Error('Please wait a minute before requesting another verification email.');
              await actions.current.sendVerificationEmail();
              update(() => setSentAt(Date.now()));
              return 'Verification email sent. Open its link, then return here and check verification. Check your spam folder if needed.';
            });
          }}
        >
          <Text style={styles.link}>Send Verification Email</Text>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        disabled={busy}
        style={styles.button}
        onPress={() => {
          void perform(async (update) => {
            const current = await actions.current.refreshIdentity();
            const enabled = current.emailVerified
              ? await new IdentityService(current).isDiscoverable() : null;
            update(() => {
              setVerified(current.emailVerified);
              setDiscoverable(enabled);
            });
            return current.emailVerified ? 'Your email is verified.' : 'Not verified yet. Open the link in your verification email first.';
          });
        }}
      >
        <Text style={styles.link}>Check Verification</Text>
      </Pressable>
      <Text accessibilityRole="header" style={[styles.title, isDark && styles.textLight]}>
        Let Contacts Find Me
      </Text>
      <Text style={text}>
        Off by default. Enabling discovery lets other verified users who look up your
        exact email find your Spackl account. It publishes only your email and account
        ID, not your name, phone number, or calendar. You can turn it off here.
      </Text>
      <Text style={text}>
        {discoverable === null ? 'Verify your email and check your account to change discovery.' : discoverable ? 'Contact discovery is on.' : 'Contact discovery is off.'}
      </Text>
      <Pressable
        accessibilityRole="button"
        disabled={busy || !verified || discoverable === null}
        style={styles.button}
        onPress={() => {
          void perform(async (update) => {
            const current = await actions.current.refreshIdentity();
            const enabled = !discoverable;
            await new IdentityService(current).setDiscoverable(enabled);
            update(() => setDiscoverable(enabled));
            return enabled ? 'Contacts can now find you by your verified email.' : 'Contact discovery is off. Existing invitations are unchanged.';
          });
        }}
      >
        <Text style={styles.link}>{discoverable ? 'Turn Off Discovery' : 'Enable Contact Discovery'}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  containerDark: { backgroundColor: '#0f172a' },
  title: { fontSize: 20, fontFamily: 'Inter_600SemiBold', color: '#0f172a', marginVertical: 16 },
  text: { color: '#334155', marginVertical: 8, lineHeight: 22 },
  textLight: { color: '#f8fafc' },
  button: { paddingVertical: 16 },
  link: { color: '#0891b2', fontFamily: 'Inter_600SemiBold', fontSize: 16 },
  error: { color: '#dc2626', marginVertical: 8 },
});
