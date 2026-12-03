import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { useAuth } from './AuthContext';
import { AvailabilityService } from '@/services/AvailabilityService';
import { CalendarSyncService, SyncCancelledError, SyncSettings } from '@/services/CalendarSyncService';
import { runCalendarWork } from '@/services/LocalEventMappingService';
import type { PrivateBusyBlock } from '@/lib/privateBusyBlocks';

interface SyncContextType {
  syncing: boolean;
  error: string | null;
  revision: number;
  settings: SyncSettings;
  lastSynced: Date | null;
  syncNow: () => Promise<boolean>;
  publish: (calendarIds: string[]) => Promise<void>;
  setAutomatic: (enabled: boolean) => Promise<void>;
  savePrivateBlock: (block: PrivateBusyBlock, revision: number) => Promise<void>;
  deletePrivateBlock: (id: string, revision: number) => Promise<void>;
}

const unavailable = async () => { throw new Error('Calendar sync is unavailable. Restart the app.'); };
const SyncContext = createContext<SyncContextType>({
  syncing: false, error: null, revision: 0,
  settings: { enabled: false, calendarIds: [], confirmed: false }, lastSynced: null,
  syncNow: unavailable, publish: unavailable, setAutomatic: unavailable,
  savePrivateBlock: unavailable, deletePrivateBlock: unavailable,
});

export function SyncProvider({ children }: { children: React.ReactNode }) {
  const { user, identityRevision } = useAuth();
  const service = useMemo(() => user ? new CalendarSyncService(user) : null,
    [user, identityRevision]);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const [settings, setSettings] = useState<SyncSettings>({ enabled: false, calendarIds: [], confirmed: false });
  const [lastSynced, setLastSynced] = useState<Date | null>(null);
  const current = useRef(service);
  current.current = service;
  const request = useRef<Promise<boolean> | null>(null);

  const syncNow = useCallback((): Promise<boolean> => {
    if (request.current) return request.current;
    if (!service || Platform.OS === 'web' || AppState.currentState !== 'active')
      return Promise.resolve(false);
    const checkActive = () => {
      if (current.current !== service || AppState.currentState !== 'active')
        throw new SyncCancelledError();
    };
    setSyncing(true);
    const waitingTimer = setTimeout(() => {
      if (current.current === service && AppState.currentState === 'active')
        setError('Still waiting for calendar sync. Check your connection; pending work will resume when it returns.');
    }, 30000);
    const work = runCalendarWork(async () => {
      checkActive();
      const saved = await service.settings();
      checkActive();
      setSettings(saved);
      await service.synchronize(checkActive);
      checkActive();
      setError(null);
      setLastSynced(new Date());
      setRevision((value) => value + 1);
      return true;
    }).catch((error: unknown) => {
      if (error instanceof SyncCancelledError) return false;
      console.error('Foreground calendar sync failed:', error);
      if (current.current === service)
        setError(error instanceof Error ? error.message : 'Calendar sync failed. Check your connection and retry.');
      return false;
    }).finally(() => {
      clearTimeout(waitingTimer);
      if (current.current === service) setSyncing(false);
      if (request.current === work) request.current = null;
    });
    request.current = work;
    return work;
  }, [service]);

  useEffect(() => {
    current.current = service;
    setError(null);
    setLastSynced(null);
    setSettings({ enabled: false, calendarIds: [], confirmed: false });
    setSyncing(false);
    request.current = null;
    if (!service || Platform.OS === 'web') return;
    let active = true;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let failures = 0;
    const start = () => {
      clearTimeout(retryTimer);
      void syncNow().then((success) => {
        if (!active || AppState.currentState !== 'active') return;
        // A failed pass leaves its durable marker, including across app restarts.
        // The next pass always rereads Firebase rather than replaying stale payloads.
        if (success) failures = 0;
        retryTimer = setTimeout(start, success ? 300000 : Math.min(5000 * 2 ** failures++, 60000));
      });
    };
    // Polling is limited to the foreground; ordinary successful passes run every five minutes.
    const subscription = AppState.addEventListener('change', (state) => {
      clearTimeout(retryTimer);
      if (state === 'active') { failures = 0; start(); }
    });
    start();
    return () => {
      active = false;
      if (current.current === service) current.current = null;
      clearTimeout(retryTimer);
      subscription.remove();
    };
  }, [service, syncNow]);

  const publish = useCallback(async (calendarIds: string[]) => {
    if (!service || !user?.emailVerified) throw new Error('Verify your email before publishing.');
    await runCalendarWork(async () => {
      const checkActive = () => {
        if (current.current !== service || AppState.currentState !== 'active')
          throw new Error('Your session changed. Reopen sharing settings and retry.');
      };
      checkActive();
      await new AvailabilityService(user.uid).publish(calendarIds, new Date(), checkActive);
      checkActive();
      await service.rememberPublication(calendarIds);
      const saved = await service.settings();
      checkActive();
      setSettings(saved);
    });
  }, [service, user?.uid, user?.emailVerified]);

  const setAutomatic = useCallback(async (enabled: boolean) => {
    if (!service) throw new Error('Sign in before changing automatic updates.');
    await runCalendarWork(async () => {
      if (current.current !== service) throw new Error('Your account changed. Please retry.');
      await service.setEnabled(enabled);
      const saved = await service.settings();
      if (current.current !== service) throw new Error('Your account changed. Please retry.');
      setSettings(saved);
    });
    if (enabled && !await syncNow())
      throw new Error('Automatic updates are enabled, but this sync did not finish. Check the sync error and retry.');
  }, [service, syncNow]);

  const changePrivateBlock = useCallback(async (
    change: (availability: AvailabilityService, ids: string[], checkActive: () => void) => Promise<void>,
  ) => {
    if (!service || !user?.emailVerified) throw new Error('Verify your email before publishing.');
    await runCalendarWork(async () => {
      const checkActive = () => {
        if (current.current !== service || AppState.currentState !== 'active')
          throw new Error('Your session changed. Reopen private busy blocks and retry.');
      };
      checkActive();
      const currentSettings = await service.settings();
      checkActive();
      await change(new AvailabilityService(user.uid), currentSettings.calendarIds, checkActive);
      try {
        checkActive();
        await service.rememberPublication(currentSettings.calendarIds);
        const saved = await service.settings();
        checkActive();
        setSettings(saved);
      } catch (error) {
        throw new Error('The block was published, but this phone could not save its sync settings. Reload and publish again before enabling automatic updates.', { cause: error });
      }
    });
  }, [service, user?.uid, user?.emailVerified]);

  const savePrivateBlock = useCallback((block: PrivateBusyBlock, revision: number) =>
    changePrivateBlock((availability, ids, checkActive) =>
      availability.savePrivateBlock(block, ids, revision, new Date(), checkActive)), [changePrivateBlock]);
  const deletePrivateBlock = useCallback((id: string, revision: number) =>
    changePrivateBlock((availability, ids, checkActive) =>
      availability.deletePrivateBlock(id, ids, revision, new Date(), checkActive)), [changePrivateBlock]);

  return (
    <SyncContext.Provider value={{ syncing, error, revision, settings, lastSynced, syncNow, publish, setAutomatic, savePrivateBlock, deletePrivateBlock }}>
      {children}
    </SyncContext.Provider>
  );
}

export const useSync = () => useContext(SyncContext);
