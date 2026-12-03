import * as Calendar from 'expo-calendar/legacy';

export async function ensureCalendarPermission() {
  const permission = await Calendar.getCalendarPermissionsAsync();
  return permission.status === 'granted'
    ? permission
    : Calendar.requestCalendarPermissionsAsync();
}
