import {
  collection,
  doc,
  getDocs,
  setDoc,
  deleteDoc,
  runTransaction,
  Timestamp,
  DocumentData,
} from 'firebase/firestore';
import { FIREBASE_FIRESTORE } from '@/firebaseConfig';
import { readDate } from '@/types/calendar';

export interface GroupMember {
  id: string;
  name: string;
  email?: string;
  phoneNumbers?: { number: string; label?: string }[];
}

export interface Group {
  id: string;
  schemaVersion: 2;
  name: string;
  description: string;
  members: GroupMember[];
  createdAt: Date;
  updatedAt: Date;
  ownerId: string;
}

function validateGroupName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 100)
    throw new Error('Group names must contain 1 to 100 characters');
  return trimmed;
}

function readGroup(id: string, data: DocumentData): Group {
  if (
    data.schemaVersion !== 2 ||
    typeof data.name !== 'string' ||
    typeof data.ownerId !== 'string' ||
    !Array.isArray(data.members)
  ) {
    throw new Error('Unsupported or invalid group data');
  }
  return {
    id,
    schemaVersion: 2,
    name: data.name,
    description: data.description,
    members: data.members,
    ownerId: data.ownerId,
    createdAt: readDate(data.createdAt, 'group creation date'),
    updatedAt: readDate(data.updatedAt, 'group update date'),
  };
}

export class GroupService {
  constructor(private readonly userId: string) {
    if (!userId) throw new Error('User ID is required');
  }

  private groups() {
    return collection(FIREBASE_FIRESTORE, 'users', this.userId, 'groups');
  }

  async createGroup(name: string, description = ''): Promise<Group> {
    const validName = validateGroupName(name);
    const ref = doc(this.groups());
    const now = new Date();
    const group: Group = {
      id: ref.id,
      schemaVersion: 2,
      name: validName,
      description,
      members: [],
      createdAt: now,
      updatedAt: now,
      ownerId: this.userId,
    };
    await setDoc(ref, {
      schemaVersion: group.schemaVersion,
      name: group.name,
      description,
      members: [],
      ownerId: this.userId,
      createdAt: Timestamp.fromDate(now),
      updatedAt: Timestamp.fromDate(now),
    });
    return group;
  }

  async getGroups(): Promise<Group[]> {
    const snapshot = await getDocs(this.groups());
    // Test-era documents are left untouched; there is no implicit migration.
    return snapshot.docs
      .filter((item) => item.data().schemaVersion === 2)
      .map((item) => readGroup(item.id, item.data()));
  }

  async renameGroup(groupId: string, name: string): Promise<Group> {
    const validName = validateGroupName(name);
    return this.changeGroup(groupId, () => ({ name: validName }));
  }

  async addContactsToGroup(
    groupId: string,
    contacts: GroupMember[],
  ): Promise<Group> {
    const members = contacts.map((contact) => {
      if (!contact.id || !contact.name)
        throw new Error('Group members need a contact ID and name');
      return {
        id: contact.id,
        name: contact.name,
        ...(contact.email ? { email: contact.email } : {}),
        ...(contact.phoneNumbers
          ? {
              phoneNumbers: contact.phoneNumbers.map((phone) => ({
                number: phone.number,
                ...(phone.label ? { label: phone.label } : {}),
              })),
            }
          : {}),
      };
    });
    return this.changeGroup(groupId, (group) => ({
      members: [
        ...new Map(
          [...group.members, ...members].map((member) => [member.id, member]),
        ).values(),
      ],
    }));
  }

  async removeContactsFromGroup(
    groupId: string,
    contactIds: string[],
  ): Promise<Group> {
    return this.changeGroup(groupId, (group) => ({
      members: group.members.filter((member) => !contactIds.includes(member.id)),
    }));
  }

  private async changeGroup(
    groupId: string,
    change: (group: Group) => Partial<Pick<Group, 'name' | 'members'>>,
  ): Promise<Group> {
    const ref = doc(this.groups(), groupId);
    return runTransaction(FIREBASE_FIRESTORE, async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) throw new Error('Group not found');
      const group = readGroup(snapshot.id, snapshot.data());
      const changes = change(group);
      const updated = {
        ...group,
        ...changes,
        updatedAt: new Date(),
      };
      transaction.update(ref, {
        ...changes,
        updatedAt: Timestamp.fromDate(updated.updatedAt),
      });
      return updated;
    });
  }

  async deleteGroup(groupId: string): Promise<void> {
    await deleteDoc(doc(this.groups(), groupId));
  }
}
