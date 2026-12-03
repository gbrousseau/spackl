import { createContext, useContext } from 'react';

export type PendingInvitations = {
  count?: number;
  failed: boolean;
};

export const PendingInvitationsContext = createContext<PendingInvitations>({
  failed: false,
});

export function usePendingInvitations() {
  return useContext(PendingInvitationsContext);
}
