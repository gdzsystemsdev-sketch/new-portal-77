/* Stream → staff auto-assignment — 100% local-only.
   Staff coverage lives directly on each schedule_shifts row as an
   assignments[] array of slots (role, assignedMemberId, status). Every
   stream (model booking, admin shift, onboarding mirror) is one parent
   record — no duplicate team shift rows. Auto-population uses each model's
   Primary Team defaults plus a lightweight conflict check (overlapping
   assignment on the same date, or approved Day Off / Emergency Leave).
   Zero Supabase, zero network. */

import { readKV, readTable, writeKV, writeTable } from '@/lib/snapshotStore';
import { safeArr, safeObj, safeTrim } from '@/lib/strings';
import { TEAM_ROLES, loadTeamRecords, type TeamOnboardingRecord } from '@/lib/teamOnboarding';

export type AssignmentStatus = 'confirmed' | 'needs_cover' | 'unassigned';

export interface StreamAssignment {
  role: string;
  assignedMemberId: string | null;
  status: AssignmentStatus;
  extraHours?: number;
}

/* ---------- Per-model required roles (admin-controlled) ----------
   The admin picks exactly which team roles each model needs. Nothing is
   hardcoded: unset models fall back to the roles already present on their
   shifts' assignments, else an empty list. */

const requiredKey = (creatorId: string) => 'minicookies_required_roles_' + safeTrim(creatorId);

export function loadRequiredRoles(creatorId: string): string[] {
  const id = safeTrim(creatorId);
  if (!id) return [];
  const saved = readKV<unknown>(requiredKey(id), null);
  if (Array.isArray(saved)) {
    const picked = saved.map((entry) => safeTrim(entry));
    return TEAM_ROLES.filter((role) => picked.includes(role));
  }
  const assigned = new Set<string>();
  for (const raw of readTable<Record<string, unknown>>('schedule_shifts')) {
    const row = safeObj(raw);
    if (safeTrim(row.creator_id) !== id) continue;
    for (const slot of assignmentsOfRow(row)) assigned.add(slot.role);
  }
  return TEAM_ROLES.filter((role) => assigned.has(role));
}

export function saveRequiredRoles(creatorId: string, roles: string[]): boolean {
  const id = safeTrim(creatorId);
  if (!id) return false;
  return writeKV(requiredKey(id), TEAM_ROLES.filter((role) => roles.includes(role)));
}

/* ---------- Primary Team defaults (per model) ---------- */

export interface PrimaryTeamConfig {
  primaryChatter: string | null;
  primaryManager: string | null;
}

const primaryKey = (creatorId: string) => 'minicookies_primary_team_' + safeTrim(creatorId);

export function loadPrimaryTeam(creatorId: string): PrimaryTeamConfig {
  const saved = readKV<Partial<PrimaryTeamConfig>>(primaryKey(creatorId), {});
  const id = (value: unknown): string | null => safeTrim(value) || null;
  return { primaryChatter: id(saved.primaryChatter), primaryManager: id(saved.primaryManager) };
}

export function savePrimaryTeam(creatorId: string, config: PrimaryTeamConfig): boolean {
  const id = safeTrim(creatorId);
  if (!id) return false;
  return writeKV(primaryKey(id), {
    primaryChatter: safeTrim(config.primaryChatter) || null,
    primaryManager: safeTrim(config.primaryManager) || null,
  });
}

/* ---------- Approved time off (Day Off / Emergency Leave) ---------- */

export type TimeOffKind = 'day_off' | 'emergency';

export interface TimeOffRecord {
  id: string;
  memberId: string;
  date: string; // ISO yyyy-mm-dd
  kind: TimeOffKind;
  reason: string;
  status: 'approved';
  created_at: string;
}

const TIME_OFF_TABLE = 'team_time_off';

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'off-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

function normalizeTimeOff(raw: unknown): TimeOffRecord | null {
  const row = safeObj(raw);
  const memberId = safeTrim(row.memberId);
  const date = safeTrim(row.date);
  if (!memberId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  return {
    id: safeTrim(row.id) || newId(),
    memberId,
    date,
    kind: safeTrim(row.kind) === 'emergency' ? 'emergency' : 'day_off',
    reason: safeTrim(row.reason),
    status: 'approved',
    created_at: safeTrim(row.created_at),
  };
}

export function loadTimeOff(): TimeOffRecord[] {
  return readTable<Record<string, unknown>>(TIME_OFF_TABLE)
    .map(normalizeTimeOff)
    .filter((row): row is TimeOffRecord => row !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function addTimeOff(memberId: string, date: string, kind: TimeOffKind, reason = ''): TimeOffRecord | null {
  const mid = safeTrim(memberId);
  const day = safeTrim(date);
  if (!mid || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const record: TimeOffRecord = {
    id: newId(),
    memberId: mid,
    date: day,
    kind: kind === 'emergency' ? 'emergency' : 'day_off',
    reason: safeTrim(reason),
    status: 'approved',
    created_at: new Date().toISOString(),
  };
  writeTable(TIME_OFF_TABLE, [
    record as unknown as Record<string, unknown>,
    ...readTable<Record<string, unknown>>(TIME_OFF_TABLE),
  ]);
  return record;
}

export function deleteTimeOff(id: string): boolean {
  const target = safeTrim(id);
  if (!target) return false;
  const rows = readTable<Record<string, unknown>>(TIME_OFF_TABLE);
  const kept = rows.filter((row) => safeTrim(safeObj(row).id) !== target);
  if (kept.length === rows.length) return false;
  writeTable(TIME_OFF_TABLE, kept);
  return true;
}

export function isOnApprovedLeave(memberId: string, dateIso: string): boolean {
  const mid = safeTrim(memberId);
  const day = safeTrim(dateIso);
  if (!mid || !day) return false;
  return loadTimeOff().some((row) => row.memberId === mid && row.date === day);
}

/* ---------- Conflict checks ---------- */

function toMinutes(time: string): number {
  const [h, m] = safeTrim(time).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function timesOverlap(startA: string, endA: string, startB: string, endB: string): boolean {
  let aStart = toMinutes(startA);
  let aEnd = toMinutes(endA);
  if (aEnd <= aStart) aEnd += 24 * 60;
  let bStart = toMinutes(startB);
  let bEnd = toMinutes(endB);
  if (bEnd <= bStart) bEnd += 24 * 60;
  return aStart < bEnd && bStart < aEnd;
}

function assignmentsOfRow(row: Record<string, unknown>): StreamAssignment[] {
  return safeArr(row.assignments, (entry) => {
    const source = safeObj(entry);
    const status = safeTrim(source.status);
    const slot: StreamAssignment = {
      role: safeTrim(source.role),
      assignedMemberId: safeTrim(source.assignedMemberId) || null,
      status: (status === 'confirmed' || status === 'needs_cover' || status === 'unassigned'
        ? status
        : 'unassigned') as AssignmentStatus,
    };
    if (typeof source.extraHours === 'number' && source.extraHours > 0) slot.extraHours = source.extraHours;
    return slot;
  }).filter((slot) => slot.role);
}

export interface SlotConflict {
  doubleBooked: boolean;
  onLeave: boolean;
}

/* Lightweight per-member conflict check for one shift slot: is the member
   already confirmed on an overlapping stream that date, or on approved
   leave? */
export function memberConflict(
  memberId: string,
  date: string,
  start: string,
  end: string,
  excludeShiftId = ''
): SlotConflict {
  const id = safeTrim(memberId);
  const day = safeTrim(date);
  if (!id || !day) return { doubleBooked: false, onLeave: false };
  const onLeave = isOnApprovedLeave(id, day);
  const doubleBooked = readTable<Record<string, unknown>>('schedule_shifts').some((raw) => {
    const row = safeObj(raw);
    if (safeTrim(row.id) === safeTrim(excludeShiftId)) return false;
    if (safeTrim(row.shift_date) !== day) return false;
    if (!timesOverlap(start, end, safeTrim(row.start_time), safeTrim(row.end_time))) return false;
    return assignmentsOfRow(row).some(
      (slot) => slot.status === 'confirmed' && slot.assignedMemberId === id
    );
  });
  return { doubleBooked, onLeave };
}

export function hasConflict(conflict: SlotConflict): boolean {
  return conflict.doubleBooked || conflict.onLeave;
}

/* ---------- Auto-assignment ---------- */

export function computeDefaultAssignments(
  creatorId: string,
  date: string,
  start: string,
  end: string,
  excludeShiftId = ''
): StreamAssignment[] {
  const primary = loadPrimaryTeam(creatorId);
  return loadRequiredRoles(creatorId).map((role) => {
    const memberId =
      role === 'Stream Chatter'
        ? primary.primaryChatter
        : role === 'Account Manager'
          ? primary.primaryManager
          : primaryMemberForRole(creatorId, role);
    if (!memberId) return { role, assignedMemberId: null, status: 'unassigned' as AssignmentStatus };
    if (hasConflict(memberConflict(memberId, date, start, end, excludeShiftId))) {
      return { role, assignedMemberId: null, status: 'needs_cover' as AssignmentStatus };
    }
    return { role, assignedMemberId: memberId, status: 'confirmed' as AssignmentStatus };
  });
}

/* Primary-team default for a role beyond the classic chatter/manager pair:
   the first approved roster member holding the role, resolved per model so
   nothing is hardcoded. */
function primaryMemberForRole(creatorId: string, role: string): string | null {
  const primary = loadPrimaryTeam(creatorId);
  const extra = (primary as unknown as Record<string, unknown>)['primary_' + role];
  if (typeof extra === 'string' && safeTrim(extra)) return safeTrim(extra);
  return approvedRoster().find((member) => member.roles.includes(role))?.id ?? null;
}

function patchShiftRow(shiftId: string, patch: Record<string, unknown>): boolean {
  const rows = readTable<Record<string, unknown>>('schedule_shifts');
  const next = rows.map((raw) => {
    const row = safeObj(raw);
    if (safeTrim(row.id) !== safeTrim(shiftId)) return raw;
    return { ...row, ...patch, updated_at: new Date().toISOString() };
  });
  if (JSON.stringify(rows) === JSON.stringify(next)) return false;
  writeTable('schedule_shifts', next);
  return true;
}

/* Populates / refreshes one shift's assignments[]: empty slots take the
   Primary Team defaults; manually picked members are kept but re-checked for
   conflicts (a time change can put them in two places at once). Writes only
   when something actually differs, so it is safe to run on every change. */
export function syncShiftAssignments(row: Record<string, unknown>): boolean {
  const shiftId = safeTrim(row.id);
  const creatorId = safeTrim(row.creator_id);
  const date = safeTrim(row.shift_date);
  if (!shiftId || !creatorId || !date) return false;
  const start = safeTrim(row.start_time);
  const end = safeTrim(row.end_time);
  const existing = assignmentsOfRow(row);
  /* A role stays on the shift when the model requires it or when someone is
     already assigned to it; everything else is dropped. */
  const required = new Set(loadRequiredRoles(creatorId));
  const kept = existing.filter((slot) => required.has(slot.role) || slot.assignedMemberId);
  const defaults = computeDefaultAssignments(creatorId, date, start, end, shiftId);
  const merged: StreamAssignment[] = kept.map((current) => {
    const fallback =
      defaults.find((slot) => slot.role === current.role) ??
      ({ role: current.role, assignedMemberId: null, status: 'unassigned' } as StreamAssignment);
    if (current.assignedMemberId) {
      if (hasConflict(memberConflict(current.assignedMemberId, date, start, end, shiftId))) {
        return { ...current, assignedMemberId: null, status: 'needs_cover' as AssignmentStatus };
      }
      return { ...current, status: 'confirmed' as AssignmentStatus };
    }
    return fallback;
  });
  if (JSON.stringify(existing) === JSON.stringify(merged)) return false;
  return patchShiftRow(shiftId, { assignments: merged });
}

/* Runs the sync across every shift — picks up model bookings and onboarding
   mirrors that were written without assignments. Content-gated writes keep
   this loop-safe. */
export function ensureShiftAssignments(): number {
  const rows = readTable<Record<string, unknown>>('schedule_shifts');
  let updated = 0;
  for (const raw of rows) {
    if (syncShiftAssignments(safeObj(raw))) updated++;
  }
  return updated;
}

/* ---------- 1-click cover assignment ---------- */

export function setAssignmentMember(shiftId: string, role: string, memberId: string | null): boolean {
  const rows = readTable<Record<string, unknown>>('schedule_shifts');
  const row = rows.map((raw) => safeObj(raw)).find((r) => safeTrim(r.id) === safeTrim(shiftId));
  if (!row) return false;
  const assignments = assignmentsOfRow(row).map((slot) =>
    slot.role === role
      ? {
          ...slot,
          assignedMemberId: safeTrim(memberId) || null,
          status: (safeTrim(memberId) ? 'confirmed' : 'needs_cover') as AssignmentStatus,
        }
      : slot
  );
  return patchShiftRow(shiftId, { assignments });
}

/* ---------- Availability & coverage views ---------- */

export function approvedRoster(): TeamOnboardingRecord[] {
  return loadTeamRecords().filter((member) => member.status === 'approved');
}

export function roleHasApprovedMembers(role: string): boolean {
  return approvedRoster().some((member) => member.roles.includes(role));
}

/* Only members matching the role who are free: not double-booked on an
   overlapping stream and not on approved leave that date. */
export function availableMembersForSlot(
  role: string,
  date: string,
  start: string,
  end: string,
  excludeShiftId = ''
): TeamOnboardingRecord[] {
  return approvedRoster()
    .filter((member) => member.roles.includes(role))
    .filter((member) => !hasConflict(memberConflict(member.id, date, start, end, excludeShiftId)));
}

/* 'covered' when every relevant slot is confirmed, 'needs_cover' when any
   relevant slot is open, null when there is nothing to cover — either no
   slots at all or no approved members for any of the roles (badge stays
   hidden). Required-role filtering happens in syncShiftAssignments, so
   roles the admin unchecked never reach this. */
export function coverageBadge(row: Record<string, unknown>): 'covered' | 'needs_cover' | null {
  const slots = assignmentsOfRow(row).filter((slot) => roleHasApprovedMembers(slot.role));
  if (slots.length === 0) return null;
  return slots.every((slot) => slot.status === 'confirmed' && slot.assignedMemberId)
    ? 'covered'
    : 'needs_cover';
}
