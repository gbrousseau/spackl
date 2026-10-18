import { EventService, ValidationError } from '@/services/EventService';
import { getDoc, setDoc, updateDoc } from 'firebase/firestore';

jest.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));

jest.mock('expo-calendar/legacy', () => ({
  Availability: { BUSY: 'BUSY' },
  EventStatus: { CONFIRMED: 'CONFIRMED' },
}));

jest.mock('@/firebaseConfig', () => ({
  FIREBASE_FIRESTORE: {},
}));

jest.mock('firebase/firestore', () => {
  const fromDate = (date: Date) => ({
    toDate: () => date,
    seconds: Math.floor(date.getTime() / 1000),
  });

  return {
    collection: jest.fn(() => ({ id: 'collection-ref' })),
    doc: jest.fn((...args: string[]) => ({
      id: args[args.length - 1] || 'doc-id',
      path: args.join('/'),
    })),
    getDoc: jest.fn(),
    setDoc: jest.fn(),
    updateDoc: jest.fn(),
    deleteDoc: jest.fn(),
    arrayUnion: jest.fn((value: unknown) => value),
    Timestamp: { fromDate },
  };
});

describe('EventService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('throws when userId is missing', () => {
    expect(() => new EventService('')).toThrow('User ID is required');
  });

  it('rejects saveEvent when title is missing', async () => {
    const service = new EventService('user-1');

    await expect(
      service.saveEvent({
        title: '   ',
        startDate: new Date('2026-01-01T10:00:00Z'),
        endDate: new Date('2026-01-01T11:00:00Z'),
      })
    ).rejects.toThrow(ValidationError);
  });

  it('rejects saveEvent when end date is before start date', async () => {
    const service = new EventService('user-1');

    await expect(
      service.saveEvent({
        title: 'Bad date event',
        startDate: new Date('2026-01-01T11:00:00Z'),
        endDate: new Date('2026-01-01T10:00:00Z'),
      })
    ).rejects.toThrow('End date cannot be before start date');
  });

  it('rejects saveEvent when attendee email is invalid', async () => {
    const service = new EventService('user-1');

    await expect(
      service.saveEvent({
        title: 'Team sync',
        startDate: new Date('2026-01-01T10:00:00Z'),
        endDate: new Date('2026-01-01T11:00:00Z'),
        attendees: [{ email: 'not-an-email' }],
      })
    ).rejects.toThrow('Invalid email for attendee 1');
  });

  it('saves a valid event to firestore for a new user event document', async () => {
    const service = new EventService('user-1');
    (getDoc as jest.Mock).mockResolvedValue({
      exists: () => false,
      data: () => ({}),
    });

    const result = await service.saveEvent({
      title: 'Team sync',
      startDate: new Date('2026-01-01T10:00:00Z'),
      endDate: new Date('2026-01-01T11:00:00Z'),
      location: 'Room 1',
      notes: 'Agenda review',
    });

    expect(result.title).toBe('Team sync');
    expect(setDoc).toHaveBeenCalledTimes(1);
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('updates firestore array when events document already exists', async () => {
    const service = new EventService('user-1');
    (getDoc as jest.Mock).mockResolvedValue({
      exists: () => true,
      data: () => ({ events: [] }),
    });

    await service.saveEvent({
      title: 'Existing doc event',
      startDate: new Date('2026-02-01T10:00:00Z'),
      endDate: new Date('2026-02-01T11:00:00Z'),
    });

    expect(updateDoc).toHaveBeenCalledTimes(1);
  });
});
