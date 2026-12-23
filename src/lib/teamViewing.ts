/* Team "Viewing as" context — 100% local-only. The selection lives in the
   shared snapshot store (minicookies_snapshot in localStorage, baselined by
   src/data/projectSnapshot.json). Sandbox previews are derived pseudo-records:
   never persisted, never counted in real team roster/earnings totals.
   Zero Supabase, zero network. */

import { readKV, writeKV } from '@/lib/snapshotStore';
import { safeTrim } from '@/lib/strings';
import {
  TEAM_ROLES,
  loadTeamMember,
  loadTeamRecords,
  type TeamOnboardingRecord,
  type TeamRole,
} from '@/lib/teamOnboarding';

export { loadTeamRecords } from '@/lib/teamOnboarding';

export const TEAM_VIEWING_KV_KEY = 'minicookies_team_viewing_id';

export interface SandboxTeamPreview {
  id: string;
  label: string;
  role: TeamRole;
}

const sandboxId = (role: string) => 'sandbox-team-' + role.toLowerCase().replace(/[^a-z]+/g, '-');

export const SANDBOX_TEAM_PREVIEWS: SandboxTeamPreview[] = TEAM_ROLES.map((role) => ({
  id: sandboxId(role),
  label: 'Sandbox — ' + role,
  role,
}));

export function isSandboxTeamId(id: string): boolean {
  return SANDBOX_TEAM_PREVIEWS.some((preview) => preview.id === id);
}

export function loadSelectedTeamMemberId(): string {
  return safeTrim(readKV<unknown>(TEAM_VIEWING_KV_KEY, ''));
}

export function saveSelectedTeamMemberId(id: string | null): boolean {
  return writeKV(TEAM_VIEWING_KV_KEY, safeTrim(id));
}

/* An approved, single-role pseudo-record so gated Team pages render the
   exact role's view, permissions and (empty) assigned models. */
export function sandboxTeamMember(preview: SandboxTeamPreview): TeamOnboardingRecord {
  return {
    id: preview.id,
    fullName: 'Sandbox ' + preview.role,
    requestedRole: preview.role,
    location: '',
    timezone: '',
    telegram: '',
    whatsapp: '',
    discord: '',
    status: 'approved',
    roles: [preview.role],
    permissions: [],
    assignedModels: [],
    pay: null,
    payoutPreferences: null,
    promotionHistory: [],
    submittedAt: '',
    adminNote: '',
    created_at: '',
    updated_at: '',
  };
}

export type TeamViewContext =
  | { kind: 'sandbox'; member: TeamOnboardingRecord }
  | { kind: 'real'; member: TeamOnboardingRecord }
  | { kind: 'default'; member: TeamOnboardingRecord | null };

export function resolveTeamViewContext(): TeamViewContext {
  const selected = loadSelectedTeamMemberId();
  if (selected) {
    const sandbox = SANDBOX_TEAM_PREVIEWS.find((preview) => preview.id === selected);
    if (sandbox) return { kind: 'sandbox', member: sandboxTeamMember(sandbox) };
    const real = loadTeamRecords().find((record) => record.id === selected);
    if (real) return { kind: 'real', member: real };
  }
  return { kind: 'default', member: loadTeamMember() };
}

/* What gated Team pages read: the selected sandbox/real member, or the
   default single application record when nothing is selected. */
export function loadActiveTeamMember(): TeamOnboardingRecord | null {
  return resolveTeamViewContext().member;
}

/* ---------- Grouping for the dropdown ---------- */

export const ROLE_GROUP_LABELS: Record<TeamRole, string> = {
  'Account Manager': 'Account Managers',
  'Stream Chatter': 'Stream Chatters',
  'Off-Platform Chatter': 'Off-Platform Chatters',
  'Personal Coach': 'Personal Coaches',
  'Profile Operator': 'Profile Operators',
  'Tech Support': 'Tech Support',
};

const ROLE_SHORT: Record<TeamRole, string> = {
  'Account Manager': 'Account Manager',
  'Stream Chatter': 'Stream',
  'Off-Platform Chatter': 'Off-Platform',
  'Personal Coach': 'Coach',
  'Profile Operator': 'Profile',
  'Tech Support': 'Tech',
};

export function primaryRoleOf(member: TeamOnboardingRecord): string {
  return member.roles[0] ?? (member.requestedRole || '');
}

/* "Jack — Stream Chatter + Off-Platform": primary role in full, extra
   roles shortened after the "+" separator. */
export function teamMemberOptionLabel(member: TeamOnboardingRecord): string {
  const name = safeTrim(member.fullName) || 'Unnamed member';
  const roles = member.roles.length > 0 ? member.roles : member.requestedRole ? [member.requestedRole] : [];
  if (roles.length === 0) return name;
  const primary = roles[0];
  const extras = roles.slice(1).map((role) => ROLE_SHORT[role as TeamRole] ?? role);
  return name + ' — ' + primary + (extras.length > 0 ? ' + ' + extras.join(' + ') : '');
}

export interface TeamMemberGroup {
  role: TeamRole;
  label: string;
  members: TeamOnboardingRecord[];
}

export interface GroupedTeamMembers {
  pending: TeamOnboardingRecord[];
  groups: TeamMemberGroup[];
}

export function groupTeamMembers(records: TeamOnboardingRecord[]): GroupedTeamMembers {
  const pending = records.filter((record) => record.status === 'pending');
  const approved = records.filter((record) => record.status === 'approved');
  const groups = TEAM_ROLES.map((role) => ({
    role,
    label: ROLE_GROUP_LABELS[role],
    members: approved.filter((record) => primaryRoleOf(record) === role),
  })).filter((group) => group.members.length > 0);
  return { pending, groups };
}
