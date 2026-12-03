import {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useAuth } from '@/context/AuthContext';
import {
  androidPushConfigured,
  PushRegistrationService,
} from '@/services/PushRegistrationService';

const unavailable = async () => {
  throw new Error('Event reminders are not available in this beta yet.');
};
interface NotificationContextType {
  isEnabled: boolean;
  available: boolean;
  eventRemindersEnabled: boolean;
  loading: boolean;
  error: string | null;
  retry: () => void;
  toggleNotifications: () => Promise<void>;
  toggleEventReminders: () => Promise<void>;
  scheduleEventReminder: (
    id: string,
    title: string,
    date: Date,
    location?: string,
  ) => Promise<void>;
  cancelEventReminders: (id: string) => Promise<void>;
}
const NotificationContext = createContext<NotificationContextType>({
  isEnabled: false,
  available: false,
  eventRemindersEnabled: false,
  loading: false,
  error: null,
  retry: () => {},
  toggleNotifications: unavailable,
  toggleEventReminders: unavailable,
  scheduleEventReminder: unavailable,
  cancelEventReminders: unavailable,
});

export function NotificationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const service = useMemo(
    () => (user ? new PushRegistrationService(user.uid) : null),
    [user?.uid, attempt],
  );
  const current = useRef(service);
  current.current = service;
  const [state, setState] = useState<{
    service: PushRegistrationService | null;
    enabled: boolean;
    loading: boolean;
    error: string | null;
  }>({ service: null, enabled: false, loading: false, error: null });
  const available = Platform.OS === 'android' && androidPushConfigured;
  const visible = state.service === service ? state : null;

  useEffect(() => {
    if (!service) {
      setState({ service, enabled: false, loading: false, error: null });
      return;
    }
    service.activate();
    if (available)
      Notifications.setNotificationHandler({
        handleNotification: async (notification) => {
          const show =
            notification.request.content.data?.recipientUid === user?.uid;
          return {
            shouldShowBanner: show,
            shouldShowList: show,
            shouldPlaySound: show,
            shouldSetBadge: false,
          };
        },
      });
    let active = true;
    const initialize = async () => {
      setState({ service, enabled: false, loading: true, error: null });
      try {
        const enabled = await service.initialize();
        if (active) setState({ service, enabled, loading: false, error: null });
      } catch (error) {
        if (!active) return;
        console.error('Notification initialization failed:', error);
        setState({
          service,
          enabled: false,
          loading: false,
          error: 'Failed to initialize notifications',
        });
      }
    };
    void initialize();
    const foreground = AppState.addEventListener('change', (value) => {
      if (value === 'active') void initialize();
    });
    const tokenListener = available
      ? Notifications.addPushTokenListener((token) => {
          if (token.type !== 'android' || typeof token.data !== 'string')
            return;
          void service.refreshToken(token.data).catch((error: unknown) => {
            if (!active) return;
            console.error('Push token refresh failed:', error);
            setState({
              service,
              enabled: false,
              loading: false,
              error:
                'Push registration could not be refreshed. Retry notification setup.',
            });
          });
        })
      : null;
    return () => {
      active = false;
      service.dispose();
      foreground.remove();
      tokenListener?.remove();
      if (available) Notifications.setNotificationHandler(null);
    };
  }, [service, available]);

  const toggleNotifications = async () => {
    if (!service || visible?.loading) return;
    const enabled = !visible?.enabled;
    setState({ service, enabled: !enabled, loading: true, error: null });
    try {
      const saved = await service.setEnabled(enabled);
      if (current.current === service)
        setState({ service, enabled: saved, loading: false, error: null });
    } catch (error) {
      if (current.current !== service) return;
      console.error('Notification registration failed:', error);
      setState({
        service,
        enabled: !enabled,
        loading: false,
        error:
          error instanceof Error ? error.message : 'Notification setup failed.',
      });
    }
  };
  return (
    <NotificationContext.Provider
      value={{
        isEnabled: visible?.enabled ?? false,
        available,
        loading: visible?.loading ?? !!service,
        error: visible?.error ?? null,
        eventRemindersEnabled: false,
        retry: () => setAttempt((value) => value + 1),
        toggleNotifications,
        toggleEventReminders: unavailable,
        scheduleEventReminder: unavailable,
        cancelEventReminders: unavailable,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
}
export const useNotifications = () => useContext(NotificationContext);
