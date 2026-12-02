import { deleteDoc, getDocFromServer, setDoc } from 'firebase/firestore';
import { emailDirectoryKey, IdentityService } from '@/services/IdentityService';

const user = { uid: 'owner', email: 'owner@example.com', emailVerified: true };

beforeEach(() => jest.clearAllMocks());

it('only publishes the verified identity after an explicit opt-in and removes it on opt-out', async () => {
  const service = new IdentityService(user);
  await service.setDiscoverable(true);
  expect(setDoc).toHaveBeenCalledWith(
    expect.objectContaining({ path: 'emailDirectory/owner@example.com' }),
    { uid: 'owner', email: 'owner@example.com' },
  );
  await service.setDiscoverable(false);
  expect(deleteDoc).toHaveBeenCalledWith(
    expect.objectContaining({ path: 'emailDirectory/owner@example.com' }),
  );
  await expect(new IdentityService({ ...user, emailVerified: false }).setDiscoverable(true))
    .rejects.toThrow('Verify your email');
});

it('deduplicates exact email lookups and excludes the current account without listing profiles', async () => {
  jest.mocked(getDocFromServer).mockImplementation(async (ref) => {
    const email = ref.id;
    return {
      exists: () => email !== 'missing@example.com',
      data: () => ({ email, uid: email === user.email ? user.uid : 'friend' }),
    } as Awaited<ReturnType<typeof getDocFromServer>>;
  });
  const matches = await new IdentityService(user).matchEmails([
    ' Friend@example.com ', 'friend@example.com', user.email, 'missing@example.com',
  ]);
  expect([...matches]).toEqual([['friend@example.com', 'friend']]);
  expect(getDocFromServer).toHaveBeenCalledTimes(3);
  expect(emailDirectoryKey(' TEST%/Name@example.com ')).toBe('test%25%2Fname@example.com');
});

it('reports failed discovery reads rather than treating them as no matches', async () => {
  jest.mocked(getDocFromServer).mockRejectedValueOnce(new Error('offline'));
  await expect(new IdentityService(user).matchEmails(['friend@example.com']))
    .rejects.toThrow('offline');
});
