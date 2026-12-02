import {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import { GroupService, Group, GroupMember } from '@/services/GroupService';
import { useAuth } from '@/context/AuthContext';

export type { Group, GroupMember as Contact } from '@/services/GroupService';

interface GroupContextType {
  groups: Group[];
  loading: boolean;
  error: string | null;
  addGroup: (name: string) => Promise<boolean>;
  renameGroup: (id: string, name: string) => Promise<boolean>;
  removeGroup: (id: string) => Promise<boolean>;
  addMemberToGroup: (groupId: string, contact: GroupMember) => Promise<boolean>;
  removeMemberFromGroup: (
    groupId: string,
    contactId: string,
  ) => Promise<boolean>;
  getContactGroups: (contactId: string) => Group[];
}

const GroupContext = createContext<GroupContextType>({
  groups: [],
  loading: false,
  error: null,
  addGroup: async () => false,
  renameGroup: async () => false,
  removeGroup: async () => false,
  addMemberToGroup: async () => false,
  removeMemberFromGroup: async () => false,
  getContactGroups: () => [],
});

export function GroupProvider({ children }: { children: React.ReactNode }) {
  const [groups, setGroups] = useState<Group[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const { user } = useAuth();
  const userId = user?.uid;
  const service = useMemo(
    () => (userId ? new GroupService(userId) : null),
    [userId],
  );
  const generation = useRef(0);

  useEffect(() => {
    const request = ++generation.current;
    setGroups([]);
    setError(null);
    setLoading(!!service);
    if (service) {
      service
        .getGroups()
        .then((loaded) => {
          if (generation.current === request) setGroups(loaded);
        })
        .catch((error) => {
          console.error('Error loading groups:', error);
          if (generation.current === request)
            setError('Failed to load groups. Restart the app to retry.');
        })
        .finally(() => {
          if (generation.current === request) setLoading(false);
        });
    }
    return () => {
      generation.current++;
    };
  }, [service]);

  const mutate = async (
    operation: (service: GroupService) => Promise<Group | string>,
  ): Promise<boolean> => {
    if (!service) {
      setError('Sign in before changing groups');
      return false;
    }
    if (loading) {
      setError('Groups are still loading. Please try again.');
      return false;
    }
    const request = generation.current;
    setError(null);
    try {
      const result = await operation(service);
      if (request !== generation.current) return false;
      setGroups((previous) => {
        if (typeof result === 'string')
          return previous.filter((group) => group.id !== result);
        return previous.some((group) => group.id === result.id)
          ? previous.map((group) => (group.id === result.id ? result : group))
          : [...previous, result];
      });
      return true;
    } catch (error) {
      console.error('Error updating groups:', error);
      if (request === generation.current)
        setError(
          error instanceof Error ? error.message : 'Failed to update groups',
        );
      return false;
    }
  };

  const visibleGroups = groups.filter((group) => group.ownerId === userId);
  return (
    <GroupContext.Provider
      value={{
        groups: visibleGroups,
        loading,
        error,
        addGroup: (name) => mutate((service) => service.createGroup(name)),
        renameGroup: (id, name) =>
          mutate((service) => service.renameGroup(id, name)),
        removeGroup: (id) =>
          mutate(async (service) => {
            await service.deleteGroup(id);
            return id;
          }),
        addMemberToGroup: (id, contact) =>
          mutate((service) => service.addContactsToGroup(id, [contact])),
        removeMemberFromGroup: (id, contactId) =>
          mutate((service) => service.removeContactsFromGroup(id, [contactId])),
        getContactGroups: (id) =>
          visibleGroups.filter((group) =>
            group.members.some((member) => member.id === id),
          ),
      }}
    >
      {children}
    </GroupContext.Provider>
  );
}

export const useGroups = () => useContext(GroupContext);
