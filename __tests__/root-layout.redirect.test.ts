import { getRedirectTarget } from '@/lib/routeRedirect';

describe('getRedirectTarget', () => {
    it('redirects unauthenticated users to auth', () => {
        expect(getRedirectTarget(null, 'home', '/home')).toBe('/(auth)');
    });

    it('does not redirect when already in auth path', () => {
        expect(getRedirectTarget(null, 'auth', '/auth/login')).toBeNull();
    });

    it('redirects authenticated users to tabs', () => {
        expect(getRedirectTarget({ uid: '1' }, 'auth', '/auth/login')).toBe('/(tabs)');
    });

    it('does not redirect when already in tabs group', () => {
        expect(getRedirectTarget({ uid: '1' }, '(tabs)', '/(tabs)')).toBeNull();
    });
});