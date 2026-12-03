import React from 'react';
import { render } from '@testing-library/react-native';
import { usePathname, useRouter, useSegments } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import RootLayout from '@/app/_layout';
jest.mock('@/components/NotificationLinkHandler', () => ({ NotificationLinkHandler: () => null }));

jest.mock('expo-router', () => ({
  useRouter: jest.fn(),
  useSegments: jest.fn(),
  usePathname: jest.fn(),
  Stack: Object.assign(({ children }: React.PropsWithChildren) => children, { Screen: () => null }),
}));
jest.mock('@expo-google-fonts/inter', () => ({ useFonts: () => [true] }));
jest.mock('@/hooks/useFrameworkReady', () => ({ useFrameworkReady: jest.fn() }));
jest.mock('@/context/AuthContext', () => ({
  AuthProvider: ({ children }: React.PropsWithChildren) => children,
  useAuth: jest.fn(),
}));
jest.mock('@/context/ThemeContext', () => ({
  ThemeProvider: ({ children }: React.PropsWithChildren) => children,
}));
jest.mock('@/context/CalendarContext', () => ({
  CalendarProvider: ({ children }: React.PropsWithChildren) => children,
}));
jest.mock('@/context/NotificationContext', () => ({
  NotificationProvider: ({ children }: React.PropsWithChildren) => children,
}));
jest.mock('@/context/ContactsContext', () => ({
  ContactsProvider: ({ children }: React.PropsWithChildren) => children,
}));
jest.mock('@/context/GroupContext', () => ({
  GroupProvider: ({ children }: React.PropsWithChildren) => children,
}));

describe('Root layout navigation', () => {
  const replace = jest.fn();
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(useRouter).mockReturnValue({
      replace, back: jest.fn(), canGoBack: jest.fn(), push: jest.fn(),
      navigate: jest.fn(), dismiss: jest.fn(), dismissTo: jest.fn(),
      dismissAll: jest.fn(), canDismiss: jest.fn(), setParams: jest.fn(),
      reload: jest.fn(), prefetch: jest.fn(),
    });
    jest.mocked(useSegments).mockReturnValue(['invitation', '[id]']);
    jest.mocked(usePathname).mockReturnValue('/invitation/123');
  });

  it('holds navigation during restoration and preserves a restored user deep link', async () => {
    jest.mocked(useAuth).mockReturnValue({ user: null, initializing: true } as ReturnType<typeof useAuth>);
    const screen = await render(<RootLayout />);
    expect(screen.getByText('Restoring your session...')).toBeTruthy();
    expect(replace).not.toHaveBeenCalled();

    jest.mocked(useAuth).mockReturnValue({ user: { uid: 'user-1' }, initializing: false } as ReturnType<typeof useAuth>);
    await screen.rerender(<RootLayout />);
    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByText('Restoring your session...')).toBeNull();
  });

  it('redirects a protected deep link only after Firebase reports no session', async () => {
    jest.mocked(useAuth).mockReturnValue({ user: null, initializing: false } as ReturnType<typeof useAuth>);
    await render(<RootLayout />);
    expect(replace).toHaveBeenCalledWith('/(auth)');
  });
});
