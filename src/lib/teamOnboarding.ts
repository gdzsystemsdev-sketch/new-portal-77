/* Local-only data layer for Team Onboarding. Stores the applicant in the
   shared snapshot store (minicookies_snapshot in localStorage, baselined by
   src/data/projectSnapshot.json) under the team_onboarding table.
   Zero Supabase calls, zero network requests. */

import { readTable, writeTable } from '@/lib/snapshotStore';
import { safeTrim } from '@/lib/strings';

export const TEAM_ROLES = [
  'Account Manager',
  'Stream Chatter',
  'Off-Platform Chatter',
  'Personal Coach',
  'Profile Operator',
  'Tech Support',
] as const;
export type TeamRole = (typeof TEAM_ROLES)[number];

export const TIMEZONES = [
  'UTC', 'GMT', 'CET', 'EET',
  'EST', 'EDT', 'CST', 'CDT', 'MST', 'MDT', 'PST', 'PDT',
  'AKST', 'HST', 'BRT', 'ART', 'WAT', 'CAT', 'EAT',
  'IST', 'GST', 'SGT', 'HKT', 'JST', 'KST',
  'AWST', 'ACST', 'AEST', 'NZST',
];

export type TeamMemberStatus = 'draft' | 'pending' | 'approved' | 'rejected';

/* ---------- Payout preferences (Team Settings) ---------- */

export const PAYOUT_METHODS = [
  'Bank Transfer / IBAN',
  'Crypto (USDT / BTC / USDC)',
  'Paxum',
  'Revolut',
] as const;
export type PayoutMethod = (typeof PAYOUT_METHODS)[number];

export interface PayoutPreferences {
  method: PayoutMethod | '';
  iban: string;
  bic: string;
  walletAddress: string;
  walletNetwork: string;
  paxumEmail: string;
  revolutTag: string;
  revolutIban: string;
}

export const EMPTY_PAYOUT_PREFERENCES: PayoutPreferences = {
  method: '',
  iban: '',
  bic: '',
  walletAddress: '',
  walletNetwork: '',
  paxumEmail: '',
  revolutTag: '',
  revolutIban: '',
};

/* ---------- Pay structure ---------- */

export const PAY_STRUCTURE_TYPES = ['fixed', 'hourly', 'percentage', 'hourly_percentage'] as const;
export type PayStructureType = (typeof PAY_STRUCTURE_TYPES)[number];

export const PAY_STRUCTURE_LABELS: Record<PayStructureType, string> = {
  fixed: 'Fixed',
  hourly: 'Hourly Only',
  percentage: 'Percentage Only',
  hourly_percentage: 'Hourly + Percentage',
};

export const FLAT_PERIODS = ['per month', 'per week', 'per shift'] as const;

export interface PayStructure {
  type: PayStructureType;
  hourlyRate: number;
  commissionPct: number;
  flatFee: number;
  flatPeriod: string;
  currency: string;
  notes: string;
}

export const EMPTY_PAY_STRUCTURE: PayStructure = {
  type: 'fixed',
  hourlyRate: 0,
  commissionPct: 0,
  flatFee: 0,
  flatPeriod: 'per month',
  currency: 'USD',
  notes: '',
};

/* ---------- Promotion history ---------- */

/* One structured change recorded on a promotion-history entry, so every
   update shows exactly what moved (e.g. "Hourly rate: $10 → $15 (+$5/hr)"). */
export interface PromotionChange {
  field:
    | 'payType'
    | 'hourlyRate'
    | 'commissionPct'
    | 'flatFee'
    | 'currency'
    | 'payNotes'
    | 'roles'
    | 'permissions'
    | 'assignedModels'
    | 'note'
    | 'other';
  label: string;
  from: string;
  to: string;
  /** Short delta chip, e.g. "+$5/hr" or "+5%". Empty for add/remove rows. */
  delta: string;
  direction: 'added' | 'removed' | 'changed';
}

export interface PromotionEntry {
  id: string;
  /** Strict dd/mm/yyyy. */
  date: string;
  title: string;
  roles: string[];
  assignedModels: string[];
  pay: PayStructure | null;
  note: string;
  /** Structured before/after diff. Legacy entries have none. */
  changes?: PromotionChange[];
}

export interface TeamOnboardingRecord {
  id: string;
  fullName: string;
  requestedRole: TeamRole | '';
  location: string;
  timezone: string;
  telegram: string;
  whatsapp: string;
  discord: string;
  status: TeamMemberStatus;
  /** Actual granted roles — stays empty until an Admin approves. */
  roles: string[];
  /** Optional per-member permission overrides, e.g. 'can-issue-payouts'. */
  permissions: string[];
  /** Creator ids this member is assigned to. */
  assignedModels: string[];
  pay: PayStructure | null;
  /** Team-member-editable payout method + details (Team Settings page). */
  payoutPreferences: PayoutPreferences | null;
  /** Newest-first audit trail of approvals, promotions and access changes. */
  promotionHistory: PromotionEntry[];
  /** Strict dd/mm/yyyy. */
  submittedAt: string;
  adminNote: string;
  created_at: string;
  updated_at: string;
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

export function fmtDMY(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return (
    String(date.getDate()).padStart(2, '0') +
    '/' +
    String(date.getMonth() + 1).padStart(2, '0') +
    '/' +
    date.getFullYear()
  );
}

export function todayDdMmYyyy(): string {
  return fmtDMY(new Date().toISOString());
}

function stringList(source: Record<string, unknown>, key: string): string[] {
  const value = source[key];
  return Array.isArray(value) ? value.map((entry) => safeTrim(entry)).filter(Boolean) : [];
}

function normalizePay(raw: unknown): PayStructure | null {
  const source = asRecord(raw);
  if (Object.keys(source).length === 0) return null;
  /* Legacy 'flat' rows migrate to 'fixed'. */
  const rawType = source.type === 'flat' ? 'fixed' : source.type;
  const type = PAY_STRUCTURE_TYPES.find((entry) => entry === rawType) ?? 'fixed';
  const num = (value: unknown): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return {
    type,
    hourlyRate: num(source.hourlyRate),
    commissionPct: num(source.commissionPct),
    flatFee: num(source.flatFee),
    flatPeriod: safeTrim(source.flatPeriod) || 'per month',
    currency: safeTrim(source.currency) || 'USD',
    notes: safeTrim(source.notes),
  };
}

function normalizePayoutPreferences(raw: unknown): PayoutPreferences | null {
  const source = asRecord(raw);
  if (Object.keys(source).length === 0) return null;
  const method = PAYOUT_METHODS.find((entry) => entry === source.method) ?? '';
  const pref: PayoutPreferences = {
    method,
    iban: safeTrim(source.iban),
    bic: safeTrim(source.bic),
    walletAddress: safeTrim(source.walletAddress),
    walletNetwork: safeTrim(source.walletNetwork),
    paxumEmail: safeTrim(source.paxumEmail),
    revolutTag: safeTrim(source.revolutTag),
    revolutIban: safeTrim(source.revolutIban),
  };
  const hasAny =
    pref.method !== '' ||
    pref.iban !== '' ||
    pref.bic !== '' ||
    pref.walletAddress !== '' ||
    pref.walletNetwork !== '' ||
    pref.paxumEmail !== '' ||
    pref.revolutTag !== '' ||
    pref.revolutIban !== '';
  return hasAny ? pref : null;
}

export function paySummary(pay: PayStructure | null): string {
  if (!pay) return 'Not set';
  const currency = pay.currency || 'USD';
  const hour = `${currency} ${pay.hourlyRate}/hr`;
  const pct = `${pay.commissionPct}%`;
  if (pay.type === 'hourly') return hour;
  if (pay.type === 'percentage') return pct;
  if (pay.type === 'hourly_percentage') return `${hour} + ${pct}`;
  return `${currency} ${pay.flatFee} ${pay.flatPeriod || 'per month'}`;
}

function newPromotionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'promo-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/* ---------- Structured save-time diff ---------- */

export interface PromotionDiffInput {
  roles: string[];
  permissions: string[];
  assignedModels: string[];
  pay: PayStructure;
  note: string;
}

const listDelta = (from: string[], to: string[]): { added: string[]; removed: string[] } => ({
  added: to.filter((entry) => !from.includes(entry)),
  removed: from.filter((entry) => !to.includes(entry)),
});

function payTypeLabel(type: PayStructureType): string {
  return PAY_STRUCTURE_LABELS[type] ?? type;
}

function money(amount: number, currency: string): string {
  const symbol = currency === 'EUR' ? '\u20ac' : currency === 'GBP' ? '\u00a3' : '$';
  return `${symbol}${amount}`;
}

/** Builds the structured before/after diff between the stored record and the form values. */
export function buildPromotionChanges(previous: PromotionDiffInput, next: PromotionDiffInput): PromotionChange[] {
  const changes: PromotionChange[] = [];
  const cur = previous.pay.currency || 'USD';
  const nextCur = next.pay.currency || 'USD';

  if (previous.pay.type !== next.pay.type) {
    changes.push({
      field: 'payType',
      label: 'Pay Type',
      from: payTypeLabel(previous.pay.type),
      to: payTypeLabel(next.pay.type),
      delta: '',
      direction: 'changed',
    });
  }
  if (previous.pay.hourlyRate !== next.pay.hourlyRate) {
    const diff = next.pay.hourlyRate - previous.pay.hourlyRate;
    changes.push({
      field: 'hourlyRate',
      label: 'Hourly Rate',
      from: `${money(previous.pay.hourlyRate, cur)}/hr`,
      to: `${money(next.pay.hourlyRate, nextCur)}/hr`,
      delta: `${diff >= 0 ? '+' : '-'}${money(Math.abs(diff), nextCur)}/hr`,
      direction: 'changed',
    });
  }
  if (previous.pay.commissionPct !== next.pay.commissionPct) {
    const diff = next.pay.commissionPct - previous.pay.commissionPct;
    changes.push({
      field: 'commissionPct',
      label: 'Commission',
      from: `${previous.pay.commissionPct}%`,
      to: `${next.pay.commissionPct}%`,
      delta: `${diff >= 0 ? '+' : '-'}${Math.abs(diff)}%`,
      direction: 'changed',
    });
  }
  if (previous.pay.flatFee !== next.pay.flatFee || previous.pay.flatPeriod !== next.pay.flatPeriod) {
    changes.push({
      field: 'flatFee',
      label: 'Flat Fee',
      from: `${money(previous.pay.flatFee, cur)} ${previous.pay.flatPeriod || 'per month'}`.trim(),
      to: `${money(next.pay.flatFee, nextCur)} ${next.pay.flatPeriod || 'per month'}`.trim(),
      delta: '',
      direction: 'changed',
    });
  }
  if (cur !== nextCur) {
    changes.push({
      field: 'currency',
      label: 'Currency',
      from: cur,
      to: nextCur,
      delta: '',
      direction: 'changed',
    });
  }
  if (previous.pay.notes !== next.pay.notes) {
    changes.push({
      field: 'payNotes',
      label: 'Pay Notes',
      from: previous.pay.notes,
      to: next.pay.notes,
      delta: '',
      direction: 'changed',
    });
  }

  const roleDelta = listDelta(previous.roles, next.roles);
  for (const role of roleDelta.added) {
    changes.push({ field: 'roles', label: 'Role', from: '', to: role, delta: '+ ' + role, direction: 'added' });
  }
  for (const role of roleDelta.removed) {
    changes.push({ field: 'roles', label: 'Role', from: role, to: '', delta: '- ' + role, direction: 'removed' });
  }

  const permDelta = listDelta(previous.permissions, next.permissions);
  for (const perm of permDelta.added) {
    changes.push({ field: 'permissions', label: 'Permission', from: '', to: perm, delta: '+ ' + perm, direction: 'added' });
  }
  for (const perm of permDelta.removed) {
    changes.push({ field: 'permissions', label: 'Permission', from: perm, to: '', delta: '- ' + perm, direction: 'removed' });
  }

  const modelDelta = listDelta(previous.assignedModels, next.assignedModels);
  for (const model of modelDelta.added) {
    changes.push({
      field: 'assignedModels',
      label: 'Assigned Model',
      from: '',
      to: model,
      delta: '+ ' + model,
      direction: 'added',
    });
  }
  for (const model of modelDelta.removed) {
    changes.push({
      field: 'assignedModels',
      label: 'Assigned Model',
      from: model,
      to: '',
      delta: '- ' + model,
      direction: 'removed',
    });
  }

  /* The promotion note is a fresh, optional remark per save — a typed note is
     recorded as an added note chip, an empty note adds nothing. */
  if (next.note) {
    changes.push({
      field: 'note',
      label: 'Promotion Note',
      from: '',
      to: next.note,
      delta: '',
      direction: 'added',
    });
  }

  return changes;
}

/** Short collapsed-row summary, e.g. "+$5/hr raise · +1 role · -2 models". */
export function promotionShortSummary(changes: PromotionChange[] | undefined, fallbackTitle: string): string {
  if (!changes || changes.length === 0) return fallbackTitle;
  const parts: string[] = [];
  const hourly = changes.find((change) => change.field === 'hourlyRate');
  if (hourly) parts.push(hourly.delta + ' raise');
  const commission = changes.find((change) => change.field === 'commissionPct');
  if (commission) parts.push(commission.delta + ' commission');
  if (changes.some((change) => change.field === 'payType')) parts.push('pay type change');
  if (changes.some((change) => change.field === 'flatFee')) parts.push('flat fee change');
  if (changes.some((change) => change.field === 'currency')) parts.push('currency change');
  if (changes.some((change) => change.field === 'payNotes')) parts.push('pay notes');
  const rolesAdded = changes.filter((change) => change.field === 'roles' && change.direction === 'added').length;
  const rolesRemoved = changes.filter((change) => change.field === 'roles' && change.direction === 'removed').length;
  if (rolesAdded > 0) parts.push('+' + rolesAdded + ' role' + (rolesAdded === 1 ? '' : 's'));
  if (rolesRemoved > 0) parts.push('-' + rolesRemoved + ' role' + (rolesRemoved === 1 ? '' : 's'));
  const permsChanged = changes.filter((change) => change.field === 'permissions').length;
  if (permsChanged > 0) parts.push(permsChanged + ' permission' + (permsChanged === 1 ? '' : 's'));
  const modelsAdded = changes.filter((change) => change.field === 'assignedModels' && change.direction === 'added').length;
  const modelsRemoved = changes.filter((change) => change.field === 'assignedModels' && change.direction === 'removed').length;
  if (modelsAdded > 0) parts.push('+' + modelsAdded + ' model' + (modelsAdded === 1 ? '' : 's'));
  if (modelsRemoved > 0) parts.push('-' + modelsRemoved + ' model' + (modelsRemoved === 1 ? '' : 's'));
  if (changes.some((change) => change.field === 'note')) parts.push('note');
  return parts.length > 0 ? parts.join(' \u00b7 ') : fallbackTitle;
}

/* ---------- Normalization (persistence round-trips) ---------- */

const PROMOTION_CHANGE_FIELDS = [
  'payType',
  'hourlyRate',
  'commissionPct',
  'flatFee',
  'currency',
  'payNotes',
  'roles',
  'permissions',
  'assignedModels',
  'note',
  'other',
] as const;

function normalizeChanges(raw: unknown): PromotionChange[] {
  if (!Array.isArray(raw)) return [];
  const out: PromotionChange[] = [];
  for (const item of raw) {
    const source = asRecord(item);
    const field = PROMOTION_CHANGE_FIELDS.find((entry) => entry === source.field);
    if (!field) continue;
    const direction = source.direction === 'added' ? 'added' : source.direction === 'removed' ? 'removed' : 'changed';
    out.push({
      field,
      label: safeTrim(source.label) || 'Change',
      from: safeTrim(source.from),
      to: safeTrim(source.to),
      delta: safeTrim(source.delta),
      direction,
    });
  }
  return out;
}

function normalizePromotionEntry(raw: unknown): PromotionEntry | null {
  const source = asRecord(raw);
  if (!safeTrim(source.id)) return null;
  const pay = normalizePay(source.pay);
  return {
    id: safeTrim(source.id),
    date: safeTrim(source.date),
    title: safeTrim(source.title),
    roles: stringList(source, 'roles'),
    assignedModels: stringList(source, 'assignedModels'),
    pay,
    note: safeTrim(source.note),
    changes: normalizeChanges(source.changes),
  };
}

export function normalizeTeamRecord(raw: unknown): TeamOnboardingRecord {
  const source = asRecord(raw);
  const now = new Date().toISOString();
  const status = (['draft', 'pending', 'approved', 'rejected'] as const).find(
    (entry) => entry === source.status
  );
  return {
    id: safeTrim(source.id) || 'team-applicant',
    fullName: safeTrim(source.fullName),
    requestedRole: TEAM_ROLES.find((role) => role === source.requestedRole) ?? '',
    location: safeTrim(source.location),
    timezone: safeTrim(source.timezone),
    telegram: safeTrim(source.telegram),
    whatsapp: safeTrim(source.whatsapp),
    discord: safeTrim(source.discord),
    status: status ?? 'draft',
    roles: stringList(source, 'roles'),
    permissions: stringList(source, 'permissions'),
    assignedModels: stringList(source, 'assignedModels'),
    pay: normalizePay(source.pay),
    payoutPreferences: normalizePayoutPreferences(source.payoutPreferences),
    promotionHistory: Array.isArray(source.promotionHistory)
      ? source.promotionHistory
          .map((entry) => normalizePromotionEntry(entry))
          .filter((entry): entry is PromotionEntry => entry !== null)
      : [],
    submittedAt: safeTrim(source.submittedAt),
    adminNote: safeTrim(source.adminNote),
    created_at: safeTrim(source.created_at) || now,
    updated_at: safeTrim(source.updated_at) || now,
  };
}

export function loadTeamMember(): TeamOnboardingRecord | null {
  const row = readTable<Record<string, unknown>>('team_onboarding')[0];
  return row ? normalizeTeamRecord(row) : null;
}

export function saveTeamMember(patch: Partial<TeamOnboardingRecord>): TeamOnboardingRecord {
  const now = new Date().toISOString();
  const base = loadTeamMember();
  const next = normalizeTeamRecord({
    ...(base ?? {}),
    ...patch,
    id: base?.id || 'team-applicant',
    created_at: base?.created_at || now,
    updated_at: now,
  });
  writeTable('team_onboarding', [next as unknown as Record<string, unknown>]);
  return next;
}

/** Reopens a pending/rejected application as an editable draft. */
export function reopenTeamApplication(): TeamOnboardingRecord {
  return saveTeamMember({ status: 'draft' });
}

/* ---------- Admin team management (all snapshot-based) ---------- */

export function loadTeamRecords(): TeamOnboardingRecord[] {
  return readTable<Record<string, unknown>>('team_onboarding').map((row) => normalizeTeamRecord(row));
}

function updateRecordById(id: string, patch: Partial<TeamOnboardingRecord>): TeamOnboardingRecord | null {
  const rows = readTable<Record<string, unknown>>('team_onboarding');
  const index = rows.findIndex((row) => safeTrim(asRecord(row).id) === id);
  if (index < 0) return null;
  const now = new Date().toISOString();
  const next = normalizeTeamRecord({
    ...asRecord(rows[index]),
    ...patch,
    id,
    updated_at: now,
  });
  const nextRows = [...rows];
  nextRows[index] = next as unknown as Record<string, unknown>;
  writeTable('team_onboarding', nextRows);
  return next;
}

/* Team-side settings writes for the selected member: profile, contact and
   payout preferences only — roles, pay and promotions stay Admin-only. */
export type TeamSettingsPatch = Partial<
  Pick<
    TeamOnboardingRecord,
    'fullName' | 'location' | 'timezone' | 'telegram' | 'whatsapp' | 'discord' | 'payoutPreferences'
  >
>;

export function updateTeamMemberSettings(id: string, patch: TeamSettingsPatch): TeamOnboardingRecord | null {
  return updateRecordById(id, patch);
}

export function approveTeamMember(
  id: string,
  roles: string[],
  assignedModels: string[],
  pay: PayStructure,
  note = ''
): TeamOnboardingRecord | null {
  const base = loadTeamRecords().find((row) => row.id === id);
  if (!base) return null;
  const entry: PromotionEntry = {
    id: newPromotionId(),
    date: todayDdMmYyyy(),
    title: 'Approved & onboarded',
    roles,
    assignedModels,
    pay,
    note,
  };
  return updateRecordById(id, {
    status: 'approved',
    roles,
    assignedModels,
    pay,
    adminNote: note,
    promotionHistory: [entry, ...base.promotionHistory],
  });
}

export function rejectTeamMember(id: string, note = ''): TeamOnboardingRecord | null {
  return updateRecordById(id, { status: 'rejected', adminNote: note });
}

export interface UpdateAccessResult {
  record: TeamOnboardingRecord | null;
  /** False when the save was skipped because nothing actually changed. */
  changed: boolean;
}

export function updateTeamMemberAccess(
  id: string,
  roles: string[],
  assignedModels: string[],
  pay: PayStructure,
  note = '',
  permissions: string[] = []
): UpdateAccessResult {
  const base = loadTeamRecords().find((row) => row.id === id);
  if (!base) return { record: null, changed: false };
  const changes = buildPromotionChanges(
    {
      roles: base.roles,
      permissions: base.permissions,
      assignedModels: base.assignedModels,
      pay: base.pay ?? { ...EMPTY_PAY_STRUCTURE },
      note: '',
    },
    {
      roles,
      permissions,
      assignedModels,
      pay,
      note,
    }
  );
  if (changes.length === 0) return { record: base, changed: false };
  const entry: PromotionEntry = {
    id: newPromotionId(),
    date: todayDdMmYyyy(),
    title: 'Roles & access updated',
    roles,
    assignedModels,
    pay,
    note,
    changes,
  };
  const record = updateRecordById(id, {
    roles,
    assignedModels,
    pay,
    permissions,
    promotionHistory: [entry, ...base.promotionHistory],
  });
  return { record, changed: true };
}
