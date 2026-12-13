// =============================================================================
// Strict DUAL isolation — Service Department (work-type) × Dhaka Zone (area).
//
// Every officer/field agent sees ONLY complaints matching BOTH their department
// AND their zone. Dept Heads see their department across all Dhaka. Triage is
// scoped to its assigned zone (and department, if set). Only Cabinet & System
// Admin see across all departments and all zones. Citizens see only their own.
// =============================================================================
import type { AuthUser, Complaint } from '../shared/types.ts';
import { isServiceDepartment } from './serviceTaxonomy.ts';

/** Area match: same city corporation AND same zone (either side unscoped = match). */
export function zoneMatch(user: AuthUser, c: Complaint): boolean {
  if (user.cityCorporation && c.cityCorporation && user.cityCorporation !== c.cityCorporation) return false;
  if (user.zone && c.zone && user.zone !== c.zone) return false;
  return true;
}

/** Department match: the user has a real service department and the complaint shares it. */
export function departmentMatch(user: AuthUser, c: Complaint): boolean {
  return isServiceDepartment(user.department) && c.department === user.department;
}

/** Whether a complaint should appear in this user's portal list (bootstrap filter). */
export function isComplaintVisibleTo(user: AuthUser, c: Complaint): boolean {
  const role = user.role;
  // Cabinet & Admin: the only roles that see across all departments and zones.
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
  // Department Head: only their own department, across all of Dhaka.
  if (role === 'DEPT_HEAD') {
    return departmentMatch(user, c);
  }
  // Department Officer & Field Agent: strict DUAL — department AND zone.
  if (role === 'DEPT_OFFICER' || role === 'FIELD_WORKER') {
    if (!departmentMatch(user, c)) return false;
    if (!zoneMatch(user, c)) return false;
    // A ticket explicitly handed to a specific peer is hidden from the others.
    if (role === 'FIELD_WORKER' && c.assignedFieldAgentId && c.assignedFieldAgentId !== user.userId) return false;
    if (role === 'DEPT_OFFICER' && c.assignedDeptOfficerId && c.assignedDeptOfficerId !== user.userId) return false;
    return true;
  }
  // Triage Officer: scoped to assigned zone (and department, if the account has one).
  if (role === 'TRIAGE_OFFICER') {
    if (!zoneMatch(user, c)) return false;
    if (isServiceDepartment(user.department) && c.department !== user.department) return false;
    return true;
  }
  return false;
}

export type RealtimeEvent = 'grievance:created' | 'grievance:assigned' | 'grievance:updated';

/** Recipient predicate per event type, honoring strict dual (department × zone) scoping. */
export function isEventRecipient(event: RealtimeEvent, user: AuthUser, c: Complaint): boolean {
  switch (event) {
    case 'grievance:created':
      // New grievance -> matching (department + zone) officers/field + triage-in-zone + Cabinet/Admin.
      return user.role !== 'CITIZEN' && isComplaintVisibleTo(user, c);
    case 'grievance:assigned':
      // Assignment -> the exact field agent, plus supervising officers + Cabinet/Admin.
      if (user.userId && c.assignedFieldAgentId === user.userId) return true;
      return user.role !== 'CITIZEN' && isComplaintVisibleTo(user, c);
    case 'grievance:updated':
      // Status/resolution -> the filing citizen + supervising officers + Cabinet/Admin.
      if (user.role === 'CITIZEN') return c.citizenUctHash === user.citizenUctHash;
      return isComplaintVisibleTo(user, c);
    default:
      return false;
  }
}
