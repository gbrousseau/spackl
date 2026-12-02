import AsyncStorage from '@react-native-async-storage/async-storage';
import { getDocs, setDoc } from 'firebase/firestore';
import { LocalEventMappingService } from '@/services/LocalEventMappingService';

describe('LocalEventMappingService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(AsyncStorage.getItem).mockResolvedValue('this-installation');
  });

  it('scopes native event IDs by both user and installation and resolves only inside that scope', async () => {
    const mapping = {
      eventId: 'cloud-event',
      eventOwnerId: 'owner',
      localEventId: 'native-id',
      localCalendarId: 'calendar',
    };
    const first = new LocalEventMappingService('owner');
    const second = new LocalEventMappingService('other-user');
    await first.save(mapping);
    await second.save({ ...mapping, localEventId: 'other-native-id' });
    expect(setDoc).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'users/owner/devices/this-installation/eventMappings/cloud-event',
      }),
      expect.objectContaining(mapping),
    );
    expect(setDoc).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'users/other-user/devices/this-installation/eventMappings/cloud-event',
      }),
      expect.objectContaining({ localEventId: 'other-native-id' }),
    );
    (getDocs as jest.Mock).mockResolvedValue({
      size: 1,
      docs: [{ id: 'cloud-event', data: () => mapping }],
    });
    expect(await first.findByLocalId('native-id')).toEqual(mapping);
  });
});
