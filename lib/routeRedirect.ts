export function getRedirectTarget(
  user: unknown,
  firstSegment: string | undefined,
  pathname: string,
  initializing = false
): '/(auth)' | '/(tabs)' | null {
  if (initializing) return null;

  const inAuthGroup = firstSegment === '(auth)' || firstSegment === 'auth';
  const inLegal = firstSegment === 'legal' || pathname === '/legal' || pathname.startsWith('/legal/');

  if (!user && !inAuthGroup && !inLegal) {
    return '/(auth)';
  }

  if (user && inAuthGroup) {
    return '/(tabs)';
  }

  return null;
}