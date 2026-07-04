import { SharedContactsService } from '@/services/SharedContactsService';
import { deleteDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';

jest.mock('@/firebaseConfig', () => ({
  FIREBASE_FIRESTORE: {},
}));

jest.mock('firebase/firestore', () => {
  const fromDate = (date: Date) => ({
    toDate: () => date,
    seconds: Math.floor(date.getTime() / 1000),
  });

  return {
    collection: jest.fn((...args: string[]) => ({ id: 'col-id', path: args.join('/') })),
    doc: jest.fn((arg1: any, arg2?: string) => {
      if (arg2) {
        return { id: arg2, path: `${arg1.path}/${arg2}` };
      }
      return { id: 'shared-doc-1', path: `${arg1.path}/shared-doc-1` };
    }),
    query: jest.fn((x: unknown) => x),
    where: jest.fn(),
    getDocs: jest.fn(),
    getDoc: jest.fn(),
    setDoc: jest.fn(),
    updateDoc: jest.fn(),
    deleteDoc: jest.fn(),
    Timestamp: { fromDate },
  };
});

describe('SharedContactsService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('throws when userId is missing', () => {
    expect(() => new SharedContactsService('')).toThrow('User ID is required');
  });

  it('shares a contact with 24h expiration', async () => {
    const service = new SharedContactsService('user-1');

    const shared = await service.shareContact('contact-1', 'view', '24h');

    expect(shared.contactId).toBe('contact-1');
    expect(shared.expiresAt).toBeDefined();
    expect(setDoc).toHaveBeenCalledTimes(1);
  });

  it('maps firestore timestamps back to dates in getSharedContacts', async () => {
    const now = new Date('2026-01-01T00:00:00Z');
    const later = new Date('2026-01-02T00:00:00Z');

    (getDocs as jest.Mock).mockResolvedValue({
      docs: [
        {
          id: 'shared-1',
          data: () => ({
            contactId: 'contact-1',
            permission: 'edit',
            duration: '24h',
            sharedAt: { toDate: () => now },
            expiresAt: { toDate: () => later },
          }),
        },
      ],
    });

    const service = new SharedContactsService('user-1');
    const contacts = await service.getSharedContacts();

    expect(contacts).toHaveLength(1);
    expect(contacts[0].sharedAt).toEqual(now);
    expect(contacts[0].expiresAt).toEqual(later);
  });

  it('removes shared contact by id', async () => {
    const service = new SharedContactsService('user-1');

    await service.removeSharedContact('shared-1');

    expect(deleteDoc).toHaveBeenCalledTimes(1);
  });

  it('converts expiresAt to Timestamp during updates', async () => {
    const service = new SharedContactsService('user-1');

    await service.updateSharedContact('shared-1', {
      permission: 'full',
      expiresAt: new Date('2026-01-08T00:00:00Z'),
    });

    expect(updateDoc).toHaveBeenCalledTimes(1);
  });
});
