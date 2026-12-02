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

    it('waits for Firebase session restoration', () => {
        expect(getRedirectTarget(null, '(tabs)', '/', true)).toBeNull();
        expect(getRedirectTarget({ uid: '1' }, 'auth', '/auth/login', true)).toBeNull();
    });

    it.each([
        ['contact', '/contact/123'],
        ['invitation', '/invitation/456'],
        ['legal', '/legal/privacy'],
    ])('preserves authenticated %s routes', (segment, path) => {
        expect(getRedirectTarget({ uid: '1' }, segment, path)).toBeNull();
    });

    it('keeps legal pages public but protects contact and invitation routes', () => {
        expect(getRedirectTarget(null, 'legal', '/legal/terms')).toBeNull();
        expect(getRedirectTarget(null, 'invitation', '/invitation/123')).toBe('/(auth)');
        expect(getRedirectTarget(null, 'contact', '/contact/123')).toBe('/(auth)');
    });
});