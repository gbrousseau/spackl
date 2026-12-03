import type { EventAttendee } from '@/types/calendar';

export function invitationRecipient(attendee: EventAttendee) {
  const recipientUid = attendee.userId || null;
  const recipientEmail = attendee.email?.trim().toLowerCase() || null;
  const recipientPhone = attendee.phoneNumber?.replace(/[\s().-]/g, '') || null;
  if (
    !recipientUid &&
    !recipientEmail &&
    (!recipientPhone || !/^\+[1-9]\d{6,14}$/.test(recipientPhone))
  ) {
    throw new Error(
      'Invitees need an email address or an international phone number including +country code.',
    );
  }
  // Use one verified delivery address, not every address belonging to a contact.
  if (recipientUid)
    return {
      key: `uid:${recipientUid}`,
      recipientUid,
      recipientEmail: null,
      recipientPhone: null,
    };
  if (recipientEmail)
    return {
      key: `email:${recipientEmail}`,
      recipientUid: null,
      recipientEmail,
      recipientPhone: null,
    };
  return {
    key: `phone:${recipientPhone}`,
    recipientUid: null,
    recipientEmail: null,
    recipientPhone,
  };
}

export function deduplicateInvitees<T extends EventAttendee>(
  attendees: T[],
): T[] {
  const unique = new Map<string, T>();
  attendees.forEach((attendee, index) => {
    if (
      attendee.email &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(attendee.email.trim())
    )
      throw new Error(`Invalid email for attendee ${index + 1}`);
    const recipient = invitationRecipient(attendee);
    if (!unique.has(recipient.key)) {
      unique.set(recipient.key, {
        ...attendee,
        ...(attendee.email
          ? { email: attendee.email.trim().toLowerCase() }
          : {}),
        ...(attendee.phoneNumber
          ? { phoneNumber: attendee.phoneNumber.replace(/[\s().-]/g, '') }
          : {}),
      });
    }
  });
  if (unique.size > 100)
    throw new Error('An event can invite up to 100 unique contacts');
  return [...unique.values()];
}
