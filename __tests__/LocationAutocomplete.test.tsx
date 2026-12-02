import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { LocationAutocomplete } from '@/components/LocationAutocomplete';

jest.mock('lodash.debounce', () => jest.fn(() => jest.fn()));
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
}));

it('passes a typed location to the event form without requiring a search suggestion', async () => {
  const onLocationSelect = jest.fn();
  const screen = await render(
    <LocationAutocomplete
      value="Original location"
      onLocationSelect={onLocationSelect}
    />,
  );
  await fireEvent.changeText(
    screen.getByPlaceholderText('Enter location'),
    'Edited meeting room',
  );
  expect(onLocationSelect).toHaveBeenCalledWith('Edited meeting room');
});
