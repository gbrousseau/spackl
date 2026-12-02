import { getDocs, runTransaction, Timestamp } from 'firebase/firestore';
import { GroupService } from '@/services/GroupService';

describe('GroupService', () => {
  beforeEach(() => jest.clearAllMocks());

  it('restores member snapshots and updates the same owner-scoped group without modifying events', async () => {
    const stored = {
      schemaVersion: 2,
      ownerId: 'owner',
      name: 'Friends',
      description: '',
      members: [{ id: 'contact-1', name: 'Alice', email: 'alice@example.com' }],
      createdAt: Timestamp.fromDate(new Date()),
      updatedAt: Timestamp.fromDate(new Date()),
    };
    const snapshot = { id: 'friends', exists: () => true, data: () => stored };
    (getDocs as jest.Mock).mockResolvedValue({ docs: [snapshot] });
    const update = jest.fn();
    (runTransaction as jest.Mock).mockImplementation((_db, work) =>
      work({ get: async () => snapshot, update }),
    );
    const service = new GroupService('owner');
    expect((await service.getGroups())[0].members).toEqual(stored.members);
    await service.addContactsToGroup('friends', [
      { id: 'contact-2', name: 'Bob' },
    ]);
    expect(update).toHaveBeenCalledTimes(1);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'users/owner/groups/friends' }),
      {
        members: [...stored.members, { id: 'contact-2', name: 'Bob' }],
        updatedAt: expect.any(Timestamp),
      },
    );
  });

  it('renames the existing group while preserving its members and creation date', async () => {
    const stored = {
      schemaVersion: 2,
      ownerId: 'owner',
      name: 'Friends',
      description: '',
      members: [{ id: 'contact-1', name: 'Alice' }],
      createdAt: Timestamp.fromDate(new Date()),
      updatedAt: Timestamp.fromDate(new Date()),
    };
    const snapshot = { id: 'friends', exists: () => true, data: () => stored };
    const update = jest.fn();
    (runTransaction as jest.Mock).mockImplementation((_db, work) =>
      work({ get: async () => snapshot, update }),
    );

    const renamed = await new GroupService('owner').renameGroup('friends', '  Co workers  ');

    expect(renamed).toMatchObject({
      id: 'friends',
      name: 'Co workers',
      members: stored.members,
      createdAt: stored.createdAt.toDate(),
    });
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'users/owner/groups/friends' }),
      { name: 'Co workers', updatedAt: expect.any(Timestamp) },
    );
  });

  it.each([' ', 'a'.repeat(101)])('rejects an invalid new group name before writing', async (name) => {
    await expect(new GroupService('owner').renameGroup('friends', name)).rejects.toThrow(
      'Group names must contain 1 to 100 characters',
    );
    expect(runTransaction).not.toHaveBeenCalled();
  });
});
