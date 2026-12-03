import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { readInvitationPush } from '@/lib/invitationPush';
import { InvitationService } from '@/services/InvitationService';

const responseKey = (value: Notifications.NotificationResponse) =>
  `${value.notification.request.identifier}:${value.notification.date}`;

export function NotificationLinkHandler() {
  const { user, initializing } = useAuth();
  const router = useRouter();
  const [response, setResponse] =
    useState<Notifications.NotificationResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const handled = useRef<string | null>(null);
  const liveResponse = useRef(response);
  liveResponse.current = response;
  const currentUid = useRef(user?.uid);
  currentUid.current = user?.uid;

  const clearResponse = async (id: string) => {
    try {
      const last = await Notifications.getLastNotificationResponseAsync();
      if (last && responseKey(last) === id)
        await Notifications.clearLastNotificationResponseAsync();
    } catch (failure) {
      console.error('Notification acknowledgement failed:', failure);
      setError(
        'Could not clear the notification. It may open again on your next launch.',
      );
    }
  };

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    let active = true;
    let receivedLive = false;
    const subscription = Notifications.addNotificationResponseReceivedListener(
      (value) => {
        receivedLive = true;
        setResponse(value);
      },
    );
    void Notifications.getLastNotificationResponseAsync()
      .then((value) => {
        if (active && !receivedLive) setResponse(value);
      })
      .catch((failure: unknown) => {
        if (!active) return;
        console.error('Notification recovery failed:', failure);
        setError(
          'Could not restore a notification. Open Invitations to check for updates.',
        );
      });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!response || initializing || handled.current === responseKey(response))
      return;
    let active = true;
    const open = async () => {
      try {
        const push = readInvitationPush(
          response.notification.request.content.data,
        );
        if (!user) {
          setError('Sign in to view this invitation.');
          return;
        }
        if (push.recipientUid !== user.uid)
          throw new Error(
            'This notification belongs to another account. Check Invitations for the signed-in account.',
          );
        setError(null);
        const invitation = await new InvitationService(user).get(
          push.invitationId,
          true,
        );
        if (
          !active ||
          currentUid.current !== user.uid ||
          liveResponse.current !== response
        )
          return;
        if (!invitation)
          throw new Error('This invitation is no longer available.');
        router.push({
          pathname: '/invitation/[id]',
          params: { id: push.invitationId },
        });
        handled.current = responseKey(response);
        await clearResponse(responseKey(response));
      } catch (failure) {
        if (!active) return;
        console.error('Notification could not be opened:', failure);
        setError(
          failure instanceof Error
            ? failure.message
            : 'Could not open this invitation. Reconnect and retry.',
        );
      }
    };
    void open();
    return () => {
      active = false;
    };
  }, [response, user, initializing, router, attempt]);

  if (!error) return null;
  return (
    <View
      accessibilityRole="alert"
      style={{ backgroundColor: '#fef2f2', padding: 16 }}
    >
      <Text style={{ color: '#991b1b' }}>{error}</Text>
      {response && handled.current !== responseKey(response) && (
        <Pressable
          accessibilityRole="button"
          onPress={() => setAttempt((value) => value + 1)}
        >
          <Text style={{ color: '#991b1b', marginTop: 8 }}>
            Retry Invitation
          </Text>
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          if (response) {
            handled.current = responseKey(response);
            void clearResponse(responseKey(response));
          }
          setResponse(null);
          setError(null);
        }}
      >
        <Text style={{ color: '#991b1b', marginTop: 8 }}>Dismiss</Text>
      </Pressable>
    </View>
  );
}
