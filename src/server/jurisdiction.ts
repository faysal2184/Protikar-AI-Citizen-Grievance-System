// =============================================================================
// Strict Dhaka (DNCC / DSCC) jurisdiction visibility rules.
//
// A grievance is routed to exactly one city corporation (DNCC north / DSCC
// south). Officers and field agents scoped to a corporation never see the
// other's complaints; only Cabinet & System Admin see all of Dhaka. Citizens
// see only their own filings.
// =============================================================================
import type { AuthUser, Complaint } from '../shared/types.ts';

/** True when the user's corporation matches the complaint's (or either is unscoped/national). */
export function jurisdictionMatch(user: AuthUser, c: Complaint): boolean {
  if (!user.cityCorporation || !c.cityCorporation) return true;
  return user.cityCorporation === c.cityCorporation;
}

/** Whether a complaint should appear in this user's portal list (bootstrap filter). */
export function isComplaintVisibleTo(user: AuthUser, c: Complaint): boolean {
  const role = user.role;
  // Cabinet & Admin: full Dhaka visibility.
  if (role === 'CABINET' || role === 'SYSTEM_ADMIN') return true;
  // Citizen: only their own grievances.
  if (role === 'CITIZEN') return c.citizenUctHash === user.citizenUctHash;
  // Explicit per-user assignment is always visible to that exact user.
  if (
    user.userId &&
    (c.assignedTriageOfficerId === user.userId ||
      c.assignedDeptOfficerId === user.userId ||
      c.assignedFieldAgentId === user.userId)
  ) {
    return true;
  }
  // Strict city-corporation isolation (the headline rule).
  if (!jurisdictionMatch(user, c)) return false;
  // A ticket explicitly handed to a specific other field agent / officer is hidden from peers.
  if (role === 'FIELD_WORKER' && c.assignedFieldAgentId && c.assignedFieldAgentId !== user.userId) {
    return false;
  }
  if (role === 'DEPT_OFFICER' && c.assignedDeptOfficerId && c.assignedDeptOfficerId !== user.userId) {
    return false;
  }
  return true;
}

export type RealtimeEvent = 'grievance:created' | 'grievance:assigned' | 'grievance:updated';

/** Recipient predicate per event type, honoring strict jurisdiction scoping. */
export function isEventRecipient(event: RealtimeEvent, user: AuthUser, c: Complaint): boolean {
  const role = user.role;
  const isAdminTier = role === 'CABINET' || role === 'SYSTEM_ADMIN';
  switch (event) {
    case 'grievance:created':
      // New grievance -> matching-jurisdiction triage officers + Cabinet/Admin.
      return isAdminTier || (role === 'TRIAGE_OFFICER' && jurisdictionMatch(user, c));
    case 'grievance:assigned':
      // Assignment -> the exact field agent, supervising dept officers, Cabinet/Admin.
      if (user.userId && c.assignedFieldAgentId === user.userId) return true;
      return isAdminTier || (role === 'DEPT_OFFICER' && jurisdictionMatch(user, c));
    case 'grievance:updated':
      // Status/resolution -> the filing citizen + supervising officers + Cabinet/Admin.
      if (role === 'CITIZEN') return c.citizenUctHash === user.citizenUctHash;
      if (isAdminTier) return true;
      return (
        (role === 'TRIAGE_OFFICER' ||
          role === 'DEPT_OFFICER' ||
          role === 'DEPT_HEAD' ||
          role === 'FIELD_WORKER') &&
        jurisdictionMatch(user, c)
      );
    default:
      return false;
  }
}
