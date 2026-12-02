import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import GroupsScreen from '@/app/groups';
import { GroupProvider } from '@/context/GroupContext';
import { useAuth } from '@/context/AuthContext';
import { useContacts } from '@/context/ContactsContext';
import { Group, GroupService } from '@/services/GroupService';

jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/context/ContactsContext', () => ({ useContacts: jest.fn() }));
jest.mock('@/context/ThemeContext', () => ({
  useTheme: () => ({ isDark: false }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/services/GroupService');

const service = jest.mocked(GroupService.prototype);
const contact = { id: 'contact-1', name: 'Alice', email: 'alice@example.com' };
const group: Group = {
  id: 'friends',
  schemaVersion: 2,
  ownerId: 'owner',
  name: 'Friends',
  description: '',
  members: [],
  createdAt: new Date(),
  updatedAt: new Date(),
};

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(useAuth).mockReturnValue({ user: { uid: 'owner' } } as ReturnType<typeof useAuth>);
  jest.mocked(useContacts).mockReturnValue({
    contacts: [contact],
    loading: false,
    error: null,
    refreshContacts: jest.fn().mockResolvedValue(undefined),
    getContact: jest.fn(),
    clearError: jest.fn(),
    matching: false,
    matchingError: null,
    matchesChecked: false,
    matchContacts: jest.fn(),
  });
  service.getGroups.mockResolvedValue([]);
  service.createGroup.mockResolvedValue(group);
  service.renameGroup.mockResolvedValue({ ...group, name: 'Co workers' });
  service.addContactsToGroup.mockResolvedValue({ ...group, name: 'Co workers', members: [contact] });
  service.removeContactsFromGroup.mockResolvedValue({ ...group, name: 'Co workers', members: [] });
  service.deleteGroup.mockResolvedValue(undefined);
});

it('creates, renames, edits members, and confirms deletion through the persisted group context', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  try {
    const screen = await render(<GroupProvider><GroupsScreen /></GroupProvider>);
    await fireEvent.press(screen.getByText('Create Group'));
    await fireEvent.changeText(screen.getByLabelText('Group name'), '  Friends  ');
    await fireEvent.press(screen.getByText('Create Group'));
    expect(service.createGroup).toHaveBeenCalledWith('Friends');

    await fireEvent.press(screen.getByLabelText('Manage Friends'));
    expect(screen.getByLabelText('Group name')).toHaveProp('value', 'Friends');
    await fireEvent.changeText(screen.getByLabelText('Group name'), 'Co workers');
    await fireEvent.press(screen.getByText('Save Name'));
    expect(service.renameGroup).toHaveBeenCalledWith('friends', 'Co workers');

    await fireEvent.press(screen.getByLabelText('Add Alice to group'));
    expect(service.addContactsToGroup).toHaveBeenCalledWith('friends', [contact]);
    expect(screen.getByText('Members (1)')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Remove Alice from group'));
    expect(service.removeContactsFromGroup).toHaveBeenCalledWith('friends', ['contact-1']);
    expect(screen.getByText('Members (0)')).toBeTruthy();

    await fireEvent.press(screen.getByText('Delete Group'));
    expect(service.deleteGroup).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0][2];
    expect(buttons?.find((button) => button.text === 'Cancel')).toBeDefined();
    await act(async () => {
      buttons?.find((button) => button.text === 'Delete Group')?.onPress?.();
    });
    await waitFor(() => {
      expect(service.deleteGroup).toHaveBeenCalledWith('friends');
      expect(screen.queryByLabelText('Manage Co workers')).toBeNull();
      expect(screen.getByText(/No groups yet/)).toBeTruthy();
    });
    expect(service.getGroups).toHaveBeenCalledTimes(1);
  } finally {
    alert.mockRestore();
  }
});

it('keeps a failed creation open with its input and error so it can be retried', async () => {
  service.createGroup.mockRejectedValueOnce(new Error('Group could not be saved'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const screen = await render(<GroupProvider><GroupsScreen /></GroupProvider>);
    await fireEvent.press(screen.getByText('Create Group'));
    await fireEvent.changeText(screen.getByLabelText('Group name'), 'Friends');
    await fireEvent.press(screen.getByText('Create Group'));

    expect(screen.getByText('Group could not be saved')).toBeTruthy();
    expect(screen.getByLabelText('Group name')).toHaveProp('value', 'Friends');
    expect(log).toHaveBeenCalled();

    await fireEvent.press(screen.getByText('Create Group'));
    expect(screen.getByLabelText('Manage Friends')).toBeTruthy();
    expect(service.createGroup).toHaveBeenCalledTimes(2);
  } finally {
    log.mockRestore();
  }
});
