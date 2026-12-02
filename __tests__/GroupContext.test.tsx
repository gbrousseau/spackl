// __tests__/GroupContext.test.tsx
import React from 'react';
import { Text, Pressable } from 'react-native';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { GroupProvider, useGroups } from '@/context/GroupContext';
import { useAuth } from '@/context/AuthContext';
import { GroupService } from '@/services/GroupService';

jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/services/GroupService');

const mockedUseAuth = useAuth as jest.Mock;
const MockedGroupService = GroupService as jest.MockedClass<
  typeof GroupService
>;

const Consumer = () => {
  const { groups, addGroup, removeGroup } = useGroups();
  return (
    <>
      <Text testID="count">{groups.length}</Text>
      <Text testID="members">
        {groups[0]?.members.map((member) => member.name).join(',')}
      </Text>
      <Pressable testID="add" onPress={() => addGroup('Family')} />
      <Pressable
        testID="remove"
        onPress={() => groups[0] && removeGroup(groups[0].id)}
      />
    </>
  );
};

describe('GroupContext', () => {
  beforeEach(() => jest.clearAllMocks());

  it('renders no groups without a signed-in user', async () => {
    mockedUseAuth.mockReturnValue({ user: null });
    const { getByTestId } = await render(
      <GroupProvider>
        <Consumer />
      </GroupProvider>,
    );
    expect(getByTestId('count').props.children).toBe(0);
    expect(MockedGroupService).not.toHaveBeenCalled();
  });

  it('loads groups on mount for a signed-in user', async () => {
    mockedUseAuth.mockReturnValue({ user: { uid: 'user-1' } });
    MockedGroupService.prototype.getGroups.mockResolvedValue([
      {
        id: 'g1',
        schemaVersion: 2,
        name: 'Family',
        description: '',
        members: [{ id: 'c1', name: 'Alice' }],
        createdAt: new Date(),
        updatedAt: new Date(),
        ownerId: 'user-1',
      },
    ]);
    const { getByTestId } = await render(
      <GroupProvider>
        <Consumer />
      </GroupProvider>,
    );
    await waitFor(() => expect(getByTestId('count').props.children).toBe(1));
    expect(getByTestId('members').props.children).toBe('Alice');
  });

  it('uses the committed group result without requiring another network read', async () => {
    mockedUseAuth.mockReturnValue({ user: { uid: 'user-1' } });
    MockedGroupService.prototype.getGroups.mockResolvedValue([]);
    MockedGroupService.prototype.createGroup.mockResolvedValue({
      id: 'new-group',
      schemaVersion: 2,
      name: 'Family',
      description: '',
      members: [],
      createdAt: new Date(),
      updatedAt: new Date(),
      ownerId: 'user-1',
    });
    const screen = await render(
      <GroupProvider>
        <Consumer />
      </GroupProvider>,
    );
    await fireEvent.press(screen.getByTestId('add'));
    await waitFor(() =>
      expect(screen.getByTestId('count').props.children).toBe(1),
    );
    expect(MockedGroupService.prototype.getGroups).toHaveBeenCalledTimes(1);
  });
});
