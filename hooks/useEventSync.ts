import { useState, useMemo } from 'react';
import { Platform } from 'react-native';
import { EventService, EventDetails } from '@/services/EventService';
import { useAuth } from '@/context/AuthContext';

export function useEventSync() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { user } = useAuth();
  const uid = user?.uid;
  const name = user?.displayName || user?.email || 'Organizer';
  const email = user?.email || '';
  const service = useMemo(
    () => (uid ? new EventService(uid, { name, email }) : null),
    [uid, name, email],
  );

  async function perform<T>(
    operation: (service: EventService) => Promise<T>,
  ): Promise<T> {
    setLoading(true);
    setError(null);
    try {
      if (!service) throw new Error('User not authenticated');
      return await operation(service);
    } catch (error) {
      setError(
        error instanceof Error ? error.message : 'Calendar operation failed',
      );
      throw error;
    } finally {
      setLoading(false);
    }
  }

  return {
    saveEvent: (details: EventDetails) =>
      perform((service) => service.saveEvent(details)),
    updateEvent: (id: string, details: Partial<EventDetails>) =>
      perform((service) =>
        Platform.OS === 'web'
          ? service.updateEvent(id, details)
          : service.updateEventByLocalId(id, details),
      ),
    deleteEvent: (id: string) =>
      perform((service) =>
        Platform.OS === 'web'
          ? service.deleteEvent(id)
          : service.deleteEventByLocalId(id),
      ),
    loading,
    error,
  };
}
