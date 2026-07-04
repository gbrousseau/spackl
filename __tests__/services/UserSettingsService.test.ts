import { UserSettingsService, ValidationError } from '@/services/UserSettingsService';
import { getDoc, setDoc, updateDoc } from 'firebase/firestore';

jest.mock('@/firebaseConfig', () => ({
  FIREBASE_FIRESTORE: {},
}));

jest.mock('firebase/firestore', () => ({
  doc: jest.fn((...args: string[]) => ({ path: args.join('/') })),
  getDoc: jest.fn(),
  setDoc: jest.fn(),
  updateDoc: jest.fn(),
}));

describe('UserSettingsService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('throws when userId is missing', () => {
    expect(() => new UserSettingsService('')).toThrow('User ID is required');
  });

  it('rejects invalid theme values', async () => {
    const service = new UserSettingsService('user-1');

    await expect(
      service.saveSettings({ theme: 'sepia' as any })
    ).rejects.toThrow(ValidationError);
  });

  it('creates new settings document when none exists', async () => {
    const service = new UserSettingsService('user-1');
    (getDoc as jest.Mock).mockResolvedValue({
      exists: () => false,
      data: () => ({}),
    });

    await service.saveSettings({
      theme: 'dark',
      calendar: {
        defaultView: 'week',
        defaultReminder: 30,
        weekStartsOn: 1,
      },
    });

    expect(setDoc).toHaveBeenCalledTimes(1);
    expect(updateDoc).not.toHaveBeenCalled();
  });

  it('updates existing settings document', async () => {
    const service = new UserSettingsService('user-1');
    (getDoc as jest.Mock).mockResolvedValue({
      exists: () => true,
      data: () => ({ theme: 'light' }),
    });

    await service.saveSettings({
      notifications: {
        enabled: true,
        eventReminders: true,
        emailNotifications: false,
        pushNotifications: true,
      },
    });

    expect(updateDoc).toHaveBeenCalledTimes(1);
  });

  it('returns null when settings doc does not exist', async () => {
    const service = new UserSettingsService('user-1');
    (getDoc as jest.Mock).mockResolvedValue({
      exists: () => false,
      data: () => ({}),
    });

    const settings = await service.getSettings();
    expect(settings).toBeNull();
  });
});
