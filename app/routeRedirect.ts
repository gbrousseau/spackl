export function getRedirectTarget(
    user: unknown,
    firstSegment: string | undefined,
    pathname: string
): '/(auth)' | '/(tabs)' | null {
    const inAuthGroup = firstSegment === '(auth)' || firstSegment === 'auth';
    const inTabsGroup = firstSegment === '(tabs)';

    if (!user && !inAuthGroup && !pathname.startsWith('/auth')) {
        return '/(auth)';
    }

    if (user && !inTabsGroup && !pathname.startsWith('/tabs')) {
        return '/(tabs)';
    }

    return null;
}
