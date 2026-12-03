import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { onSnapshot, Timestamp } from 'firebase/firestore';
import { useLocalSearchParams } from 'expo-router';
import { AvailabilityService } from '@/services/AvailabilityService';
import AvailabilityScreen from '@/app/availability/[uid]';

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn() }),
  useLocalSearchParams: jest.fn(),
  useFocusEffect: (callback: () => (() => void) | undefined) => {
    const React = jest.requireActual('react');
    React.useEffect(callback, [callback]);
  },
}));
jest.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'recipient', emailVerified: true } }),
}));
jest.mock('@/context/ThemeContext', () => ({ useTheme: () => ({ isDark: false }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0 }),
}));
jest.mock('@/services/AvailabilityService', () => ({
  ...jest.requireActual('@/services/AvailabilityService'),
  AvailabilityService: jest.fn(),
}));

let permission: (snapshot: { exists: () => boolean; data: () => { ownerId: string; recipientUid: string }; metadata: { fromCache: boolean } }) => void;
let publicationUpdate: (snapshot: { exists: () => boolean; data: () => { publishedAt: Timestamp }; metadata: { fromCache: boolean } }) => void;
let permissionFailure: (error: unknown) => void;
let publicationFailure: (error: unknown) => void;
const read = jest.fn();
const unsubscribe = jest.fn();
let sendInitialPublication: boolean;
const day = new Date();
day.setHours(0, 0, 0, 0);
const end = new Date(day);
end.setDate(end.getDate() + 1);
const publication = {
  windowStart: day,
  windowEnd: end,
  publishedAt: new Date(),
  blocks: [{
    startDate: new Date(day.valueOf() + 10 * 3600000),
    endDate: new Date(day.valueOf() + 11 * 3600000),
  }],
};

beforeEach(() => {
  jest.clearAllMocks();
  sendInitialPublication = false;
  AppState.currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation(() => ({ remove: jest.fn() }));
  jest.mocked(useLocalSearchParams).mockReturnValue({ uid: 'owner' });
  (AvailabilityService as jest.Mock).mockImplementation(() => ({ read }));
  read.mockResolvedValue(publication);
  (onSnapshot as jest.Mock).mockImplementation((ref, _options, callback, failure) => {
    if (ref.path === 'availability/owner') {
      publicationUpdate = callback;
      publicationFailure = failure;
      if (sendInitialPublication)
        callback({ exists: () => true, data: () => ({ publishedAt: Timestamp.fromDate(publication.publishedAt) }), metadata: { fromCache: false } });
      return unsubscribe;
    }
    permission = callback;
    permissionFailure = failure;
    callback({ exists: () => true, data: () => ({ ownerId: 'owner', recipientUid: 'recipient' }), metadata: { fromCache: false } });
    return unsubscribe;
  });

});

afterEach(() => jest.restoreAllMocks());

it('shows only busy/free intervals and clears them when permission is revoked', async () => {
  const screen = await render(<AvailabilityScreen />);
  expect(screen.getByText('Busy')).toBeTruthy();
  expect(screen.getAllByText('Free')).toHaveLength(2);
  await act(async () => permission({
    exists: () => false, data: () => ({ ownerId: 'owner', recipientUid: 'recipient' }),
    metadata: { fromCache: false },
  }));
  expect(screen.queryByText('Busy')).toBeNull();
  expect(screen.queryByText('Free')).toBeNull();
  expect(screen.getByText(/revoked/)).toBeTruthy();
  await screen.unmount();
  expect(unsubscribe).toHaveBeenCalledTimes(2);
});

it('automatically rereads shared intervals when the owner publishes a new snapshot', async () => {
  const screen = await render(<AvailabilityScreen />);
  const updated = new Date(publication.publishedAt.valueOf() + 1000);
  read.mockResolvedValue({ ...publication, publishedAt: updated, blocks: [] });
  sendInitialPublication = false;
  await act(async () => publicationUpdate({
    exists: () => true, data: () => ({ publishedAt: Timestamp.fromDate(updated) }),
    metadata: { fromCache: false },
  }));
  expect(read).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('Busy')).toBeNull();
  expect(screen.getByText('Free')).toBeTruthy();
});

it('refreshes when the first live publication snapshot is newer than the completed read', async () => {
  sendInitialPublication = false;
  const screen = await render(<AvailabilityScreen />);
  expect(screen.getByText('Busy')).toBeTruthy();
  const updated = new Date(publication.publishedAt.valueOf() + 1000);
  read.mockResolvedValue({ ...publication, publishedAt: updated, blocks: [] });
  await act(async () => publicationUpdate({
    exists: () => true, data: () => ({ publishedAt: Timestamp.fromDate(updated) }),
    metadata: { fromCache: false },
  }));
  expect(read).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('Busy')).toBeNull();
});

it('never describes stale or out-of-range data as free', async () => {
  read.mockResolvedValueOnce({ ...publication, publishedAt: new Date(Date.now() - 25 * 3600000) });
  const screen = await render(<AvailabilityScreen />);
  expect(screen.getByText(/over 24 hours old/)).toBeTruthy();
  expect(screen.queryByText('Free')).toBeNull();
  read.mockResolvedValue(publication);
  await fireEvent.press(screen.getByText('Refresh Availability'));
  await fireEvent.press(screen.getByText('Next Day'));
  expect(screen.getByText(/outside the published range/)).toBeTruthy();
  expect(screen.queryByText('Free')).toBeNull();
});

it('clears displayed availability when only cached authorization is available', async () => {
  const screen = await render(<AvailabilityScreen />);
  expect(screen.getByText('Busy')).toBeTruthy();
  await act(async () => permission({
    exists: () => true, data: () => ({ ownerId: 'owner', recipientUid: 'recipient' }),
    metadata: { fromCache: true },
  }));
  expect(screen.queryByText('Busy')).toBeNull();
  expect(screen.getByText(/live connection/)).toBeTruthy();
});

it('clears shared intervals while backgrounded and reloads them on foreground return', async () => {
  let change: (state: 'active' | 'background') => void = () => {};
  const listener = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => {
    change = callback;
    return { remove: jest.fn() };
  });
  try {
    const screen = await render(<AvailabilityScreen />);
    expect(screen.getByText('Busy')).toBeTruthy();
    await act(async () => {
      AppState.currentState = 'background';
      change('background');
    });
    expect(screen.queryByText('Busy')).toBeNull();
    await act(async () => {
      AppState.currentState = 'active';
      change('active');
    });
    expect(read).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Busy')).toBeTruthy();
    await screen.unmount();
  } finally { listener.mockRestore(); }
});

it('reports failed reads instead of showing an empty day as free', async () => {
  read.mockRejectedValueOnce(new Error('Publication could not be loaded'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const screen = await render(<AvailabilityScreen />);
    expect(screen.getByText('Publication could not be loaded')).toBeTruthy();
    await act(async () => permission({
      exists: () => true, data: () => ({ ownerId: 'owner', recipientUid: 'recipient' }),
      metadata: { fromCache: false },
    }));
    expect(screen.getByText('Publication could not be loaded')).toBeTruthy();
    expect(screen.queryByText('Free')).toBeNull();
    expect(screen.queryByText(/has not been published/)).toBeNull();
  } finally { log.mockRestore(); }
});

it.each(['read', 'permission', 'publication'])('treats a denied %s as blocked access, not a Firebase system error', async (source) => {
  const denied = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' });
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    if (source === 'read') read.mockRejectedValueOnce(denied);
    const screen = await render(<AvailabilityScreen />);
    if (source !== 'read') {
      expect(screen.getByText('Busy')).toBeTruthy();
      await act(async () => (source === 'permission' ? permissionFailure : publicationFailure)(denied));
    }
    expect(screen.getByText(/revoked/)).toBeTruthy();
    expect(screen.queryByText('Missing or insufficient permissions.')).toBeNull();
    expect(screen.queryByText('Busy')).toBeNull();
    expect(screen.queryByText('Free')).toBeNull();
    expect(screen.queryByText(/has not been published/)).toBeNull();
    expect(log).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Refresh Availability'));
    expect(screen.getByText('Busy')).toBeTruthy();
  } finally { log.mockRestore(); }
});

it('does not let a late denied read overwrite an already confirmed revocation', async () => {
  let rejectRead!: (error: Error) => void;
  read.mockReturnValueOnce(new Promise((_resolve, reject) => { rejectRead = reject; }));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const screen = await render(<AvailabilityScreen />);
    await act(async () => permission({
      exists: () => false, data: () => ({ ownerId: 'owner', recipientUid: 'recipient' }),
      metadata: { fromCache: false },
    }));
    await act(async () => permission({
      exists: () => true, data: () => ({ ownerId: 'owner', recipientUid: 'recipient' }),
      metadata: { fromCache: true },
    }));
    await act(async () => rejectRead(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })));
    expect(screen.getByText(/revoked/)).toBeTruthy();
    expect(screen.queryByText('Missing or insufficient permissions.')).toBeNull();
    expect(screen.queryByText(/live connection/)).toBeNull();
    expect(screen.queryByText('Free')).toBeNull();
    expect(log).not.toHaveBeenCalled();
  } finally { log.mockRestore(); }
});

it('still reports unexpected listener failures instead of claiming access was revoked', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const screen = await render(<AvailabilityScreen />);
    await act(async () => permissionFailure(Object.assign(new Error('Network unavailable'), { code: 'unavailable' })));
    expect(screen.getByText('Network unavailable')).toBeTruthy();
    expect(screen.queryByText(/revoked/)).toBeNull();
    expect(screen.queryByText('Free')).toBeNull();
    expect(log).toHaveBeenCalledTimes(1);
  } finally { log.mockRestore(); }
});
