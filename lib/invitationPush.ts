export type InvitationPush = {
  kind: 'invitation';
  invitationId: string;
  recipientUid: string;
};

export function readInvitationPush(data: unknown): InvitationPush {
  if (
    !data ||
    typeof data !== 'object' ||
    !('kind' in data) ||
    data.kind !== 'invitation' ||
    !('invitationId' in data) ||
    typeof data.invitationId !== 'string' ||
    !data.invitationId ||
    data.invitationId.length > 1500 ||
    data.invitationId.includes('/') ||
    !('recipientUid' in data) ||
    typeof data.recipientUid !== 'string' ||
    !data.recipientUid ||
    data.recipientUid.length > 128
  )
    throw new Error(
      'This notification cannot be opened. Check your Invitations tab.',
    );
  return {
    kind: 'invitation',
    invitationId: data.invitationId,
    recipientUid: data.recipientUid,
  };
}
