import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '@/context/ThemeContext';

export function SharedCalendars() {
  const { isDark } = useTheme();
  return (
    <View style={styles.container}>
      <Text style={[styles.title, isDark && styles.textLight]}>
        Calendar Sharing
      </Text>
      <Text style={styles.description}>
        Temporarily unavailable while private busy/free-only sharing is rebuilt.
        Event details are not being shared.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16 },
  title: { fontFamily: 'Inter_600SemiBold', fontSize: 16, color: '#0f172a' },
  textLight: { color: '#f8fafc' },
  description: { color: '#64748b', marginTop: 8 },
});
