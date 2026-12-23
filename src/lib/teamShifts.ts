/* Local-only data layer for the Team "My Shifts & Schedule" page.
   Real shifts live in the shared schedule_shifts table (the same rows the
   Admin Schedule and Model Booked Streams read) tagged with team_member_id.
   Check-in state and handoff notes are written back onto those rows.
   Sandbox previews get deterministic mock shifts derived at read time —
   never persisted into schedule_shifts — with their check-in/note state kept
   in a separate KV so real data is never touched. Zero Supabase, zero network. */

import { readKV, readTable, writeKV, writeTable } from '@/lib/snapshotStore';
import { safeObj, safeTrim } from '@/lib/strings';
import { addDays, isoDate } from '@/lib/schedule';
import { TEAM_ROLES, type TeamOnboardingRecord } from '@/lib/teamOnboarding';

export type TeamShiftStatus = 'Upcoming' | 'Live Now' | 'Completed' | 'Cancelled';

export interface TeamShift {
  id: string;
  modelName: string;
  platforms: string[];
  /** ISO yyyy-mm-dd (display is strict dd/mm/yyyy). */
  date: string;
  start: string;
  end: string;
  category: 'streaming' | 'off_platform' | 'subscription';
  status: TeamShiftStatus;
  notes: string;
  handoffNote: string;
  checkInAt: string;
  checkOutAt: string;
  sandbox: boolean;
}

export const STATUS_PILL: Record<TeamShiftStatus, string> = {
  Upcoming: 'border-[#FF1493]/30 bg-[#FF1493]/10 text-[#FF1493]',
  'Live Now': 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  Completed: 'border-white/15 bg-white/5 text-[#888888]',
  Cancelled: 'border-red-400/30 bg-red-400/10 text-red-300',
};

/* ---------- Sandbox mock shifts (preview-only, never persisted) ---------- */

const SANDBOX_KV_KEY = 'minicookies_team_sandbox_shifts';

interface SandboxShiftState {
  status?: TeamShiftStatus;
  handoffNote?: string;
  checkInAt?: string;
  checkOutAt?: string;
}

function sandboxState(): Record<string, SandboxShiftState> {
  return readKV<Record<string, SandboxShiftState>>(SANDBOX_KV_KEY, {});
}

function roleCategory(role: string): TeamShift['category'] {
  if (role === 'Account Manager' || role === 'Profile Operator') return 'off_platform';
  if (role === 'Personal Coach' || role === 'Tech Support') return 'subscription';
  return 'streaming';
}

function rolePlatforms(role: string): string[] {
  if (role === 'Account Manager' || role === 'Profile Operator') return ['WhatsApp', 'Telegram'];
  if (role === 'Personal Coach' || role === 'Tech Support') return ['OnlyFans', 'Fansly'];
  return ['Stripchat', 'Chaturbate'];
}

/* Deterministic per-day ids so sandbox note/check-in state survives reloads
   (ids shift only when the day itself rolls over). */
function sandboxShiftId(memberId: string, offset: number): string {
  return memberId + ':' + isoDate(addDays(new Date(), offset));
}

function sandboxShifts(member: TeamOnboardingRecord): TeamShift[] {
  const role = member.roles[0] ?? (member.requestedRole || TEAM_ROLES[0]);
  const category = roleCategory(role);
  const platforms = rolePlatforms(role);
  const state = sandboxState();
  const specs: { offset: number; modelName: string; start: string; end: string; status: TeamShiftStatus }[] = [
    { offset: -1, modelName: 'Sara', start: '18:00', end: '02:00', status: 'Completed' },
    { offset: 0, modelName: 'Amy', start: '20:00', end: '04:00', status: 'Upcoming' },
    { offset: 1, modelName: 'Sara', start: '19:00', end: '03:00', status: 'Upcoming' },
  ];
  return specs.map((spec, index) => {
    const id = sandboxShiftId(member.id, spec.offset);
    const saved = state[id] ?? {};
    return {
      id,
      modelName: spec.modelName,
      platforms,
      date: isoDate(addDays(new Date(), spec.offset)),
      start: spec.start,
      end: spec.end,
      category,
      status: saved.status ?? spec.status,
      notes: index === 0 ? 'Preview shift — nothing here affects real data.' : '',
      handoffNote: saved.handoffNote ?? '',
      checkInAt: saved.checkInAt ?? '',
      checkOutAt: saved.checkOutAt ?? '',
      sandbox: true,
    };
  });
}

function saveSandboxState(shiftId: string, patch: SandboxShiftState): boolean {
  const state = sandboxState();
  state[shiftId] = { ...state[shiftId], ...patch };
  return writeKV(SANDBOX_KV_KEY, state);
}

/* ---------- Real shifts (shared schedule_shifts rows) ---------- */

function nowMinutes(): number {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function deriveStatus(row: Record<string, unknown>): TeamShiftStatus {
  const stored = safeTrim(row.team_status);
  if (stored === 'Live Now' || stored === 'Completed' || stored === 'Cancelled' || stored === 'Upcoming') {
    return stored;
  }
  if (safeTrim(row.status) === 'Completed') return 'Completed';
  if (safeTrim(row.status) === 'Missed') return 'Cancelled';
  const today = isoDate(new Date());
  const date = safeTrim(row.shift_date);
  const start = minutesOf(safeTrim(row.start_time));
  const end = minutesOf(safeTrim(row.end_time));
  const now = nowMinutes();
  if (date < today) return 'Completed';
  if (date > today) return 'Upcoming';
  if (now >= start && now < Math.max(end, start + 1)) return 'Live Now';
  return now < start ? 'Upcoming' : 'Completed';
}

function categoryOf(row: Record<string, unknown>): TeamShift['category'] {
  const raw = safeTrim(row.category);
  if (raw === 'off_platform' || raw === 'subscription') return raw;
  return 'streaming';
}

function platformsOf(row: Record<string, unknown>): string[] {
  return safeTrim(row.platform)
    .split('·')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/* Model names are resolved from the creators table so the page never needs
   extra loaders. */
function creatorNameOf(creatorId: string): string {
  const row = safeObj(
    readTable<Record<string, unknown>>('creators').find((c) => safeObj(c).id === creatorId)
  );
  const name = safeTrim(row.display_name) || safeTrim(row.name) || safeTrim(row.stage_name);
  return name || 'Unknown model';
}

/* The page's single read: the selected member's shifts (mock when sandbox),
   with model display names resolved from the creators table. */
export function loadTeamShifts(member: TeamOnboardingRecord | null): TeamShift[] {
  if (!member) return [];
  if (member.id.startsWith('sandbox-team-')) return sandboxShifts(member);
  return readTable<Record<string, unknown>>('schedule_shifts')
    .map((row) => safeObj(row))
    .filter((row) => safeTrim(row.team_member_id) === member.id)
    .map((row) => {
      const start = safeTrim(row.start_time) || '00:00';
      const end = safeTrim(row.end_time) || '00:00';
      return {
        id: safeTrim(row.id),
        modelName: creatorNameOf(safeTrim(row.creator_id)),
        platforms: platformsOf(row),
        date: safeTrim(row.shift_date),
        start,
        end,
        category: categoryOf(row),
        status: deriveStatus(row),
        notes: safeTrim(row.notes),
        handoffNote: safeTrim(row.handoff_note),
        checkInAt: safeTrim(row.check_in_at),
        checkOutAt: safeTrim(row.check_out_at),
        sandbox: false,
      } satisfies TeamShift;
    })
    .filter((shift) => shift.id && shift.date)
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
}

function patchShiftRow(shiftId: string, patch: Record<string, unknown>): boolean {
  const rows = readTable<Record<string, unknown>>('schedule_shifts');
  const next = rows.map((row) => {
    if (safeObj(row).id !== shiftId) return row;
    return { ...safeObj(row), ...patch, updated_at: new Date().toISOString() };
  });
  if (JSON.stringify(rows) === JSON.stringify(next)) return false;
  writeTable('schedule_shifts', next);
  return true;
}

export function checkInShift(member: TeamOnboardingRecord, shift: TeamShift): boolean {
  const at = new Date().toISOString();
  if (shift.sandbox) return saveSandboxState(shift.id, { status: 'Live Now', checkInAt: at });
  return patchShiftRow(shift.id, { team_status: 'Live Now', check_in_at: at });
}

export function checkOutShift(member: TeamOnboardingRecord, shift: TeamShift): boolean {
  const at = new Date().toISOString();
  if (shift.sandbox) return saveSandboxState(shift.id, { status: 'Completed', checkOutAt: at });
  return patchShiftRow(shift.id, { team_status: 'Completed', check_out_at: at });
}

export function saveHandoffNote(member: TeamOnboardingRecord, shift: TeamShift, note: string): boolean {
  if (shift.sandbox) return saveSandboxState(shift.id, { handoffNote: note });
  return patchShiftRow(shift.id, { handoff_note: note });
}
