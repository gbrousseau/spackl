import React from 'react';
import { render } from '@testing-library/react-native';
import { Redirect } from 'expo-router';
import '@testing-library/jest-dom';

jest.mock('expo-router', () => {
  const React = require('react');
  const { View, Text } = require('react-native');
  return {
    Redirect: ({ href }: { href: string }) => (
      React.createElement(View, null, React.createElement(Text, null, `Redirected to ${href}`))
    ),
  };
});

describe('expo-router manual mock', () => {
  it('should use the mocked Redirect', async () => {
    const { toJSON } = await render(<Redirect href="/home" />);
    expect(toJSON()).toMatchSnapshot();
  });
});