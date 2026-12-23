/* Local-only data layer for the Team "My Earnings & Payouts" page.
   One canonical ledger in the snapshot store (team_payouts): a single record
   per (member_id, period_id) with a unified 5-step status. Both Admin →
   Payouts → Team Payouts and Team → My Earnings & Payouts read and write the
   exact same records — no separate active/archived copies — so a Payment
   Issued receipt shows on both sides the moment it is saved.
   Hourly/percentage periods are admin-picked dd/mm/yyyy From–To ranges;
   fixed pay derives one calendar-month billing cycle (01/mm/yyyy – end).
   Hours come from the member's own shift check-in/out logs, gross from their
   assigned models' revenue entries. Amounts recalculate live from the
   member's CURRENT pay config until requested; at issue the rate/hours/gross
   snapshot and amount freeze so future raises never mutate old receipts.
   Sandbox previews derive figures at read time and never persist. Zero
   Supabase, zero network. */

import { readTable, writeTable } from '@/lib/snapshotStore';
import { safeObj, safeTrim } from '@/lib/strings';
import {
  loadTeamRecords,
  paySummary,
  type PayStructure,
  type TeamOnboardingRecord,
} from '@/lib/teamOnboarding';
import { loadTeamShifts } from '@/lib/teamShifts';
import { assignmentsOfRowSafe } from '@/lib/teamPayoutsAssignments';
import { ddMmYyyyToIso, isoToDdMmYyyy } from '@/lib/payouts';
import type { ProofAttachment } from '@/lib/proofScreenshot';

/* Unified status enum — identical on Admin and Team sides. */
export type TeamPayoutStage =
  | 'unrequested'
  | 'processing'
  | 'ready'
  | 'requested'
  | 'issued';

export const TEAM_PAYOUT_STEPS: { key: TeamPayoutStage; label: string }[] = [
  { key: 'unrequested', label: 'Unrequested' },
  { key: 'processing', label: 'Funds Processing' },
  { key: 'ready', label: 'Ready for Request' },
  { key: 'requested', label: 'Payout Requested' },
  { key: 'issued', label: 'Payment Issued' },
];

export const TEAM_STAGE_PILL: Record<TeamPayoutStage, string> = {
  unrequested: 'border-white/10 bg-black/40 text-[#888888]',
  processing: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
  ready: 'border-sky-400/30 bg-sky-400/10 text-sky-300',
  requested: 'border-[#FF1493]/30 bg-[#FF1493]/10 text-[#FF1493]',
  issued: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
};

export const TEAM_STAGE_LABEL: Record<TeamPayoutStage, string> = {
  unrequested: 'Unrequested',
  processing: 'Funds Processing',
  ready: 'Ready for Request',
  requested: 'Payout Requested',
  issued: 'Payment Issued',
};

/* Canonical ledger record — one per member + payout period. */
export interface TeamPayoutRecord {
  id: string;
  member_id: string;
  /** Period identity: `fixed:yyyy-mm` for calendar-month billing cycles, or
      `range:yyyy-mm-dd_yyyy-mm-dd` for admin-picked From–To periods. */
  periodId: string;
  /** Pay structure this period was created under ('fixed' | 'hourly' | ...). */
  payType: PayStructure['type'];
  /** ISO yyyy-mm-dd. */
  periodFrom: string;
  /** ISO yyyy-mm-dd. */
  periodTo: string;
  status: TeamPayoutStage;
  /** Live (pre-issue) computed amount. */
  amount: number;
  /** Manual admin overrides — null means "derive from shift logs / revenue". */
  manualHours: number | null;
  manualGross: number | null;
  /** Frozen at issue: never mutate after future pay raises. */
  snapshotRate: number | null;
  snapshotHours: number | null;
  snapshotGross: number | null;
  snapshotCommissionPct: number | null;
  lockedAmount: number | null;
  /** Rate string at request time, for "Rate changed since request" detection. */
  requestedRateSummary: string;
  method: string;
  requestedAt: string; // dd/mm/yyyy
  issuedAt: string; // dd/mm/yyyy
  receiptRef: string;
  receiptNote: string;
  proof: ProofAttachment | null;
  proofTx: ProofAttachment | null;
  updated_at: string;
}

/* ---------- dd/mm/yyyy + formatting helpers ---------- */

export function fmtDdMmYyyy(dateIso: string): string {
  const [y, m, d] = safeTrim(dateIso).split('-').map(Number);
  if (!y || !m || !d) return safeTrim(dateIso);
  return String(d).padStart(2, '0') + '/' + String(m).padStart(2, '0') + '/' + y;
}

export function todayDdMmYyyy(): string {
  return fmtDdMmYyyy(new Date().toISOString().slice(0, 10));
}

export function fmtUsd(value: number): string {
  return '$' + (Number.isFinite(value) ? value : 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/* ---------- Period identity helpers ---------- */

export function fixedPeriodId(cycleKey: string): string {
  return 'fixed:' + cycleKey;
}

export function rangePeriodId(fromIso: string, toIso: string): string {
  return 'range:' + fromIso + '_' + toIso;
}

export function cycleKeyOf(date = new Date()): string {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0');
}

/* 01/mm/yyyy – end/mm/yyyy for a yyyy-mm billing cycle. */
export function fixedCycleRange(cycleKey: string): { from: string; to: string } {
  const [year, month] = cycleKey.split('-').map(Number);
  if (!year || !month) return { from: '', to: '' };
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return {
    from: year + '-' + mm + '-01',
    to: year + '-' + mm + '-' + String(lastDay).padStart(2, '0'),
  };
}

export function periodLabelOf(record: Pick<TeamPayoutRecord, 'periodFrom' | 'periodTo' | 'payType'>): string {
  if (!record.periodFrom || !record.periodTo) return 'Select Dates';
  return fmtDdMmYyyy(record.periodFrom) + ' – ' + fmtDdMmYyyy(record.periodTo);
}

/* ---------- Normalization / store access ---------- */

function normalizeProof(value: unknown, fallbackName: string): ProofAttachment | null {
  const source = safeObj(value);
  const dataUrl = safeTrim(source.dataUrl);
  return dataUrl.startsWith('data:image/')
    ? {
        dataUrl,
        fileName: safeTrim(source.fileName) || fallbackName,
        uploadedAt: safeTrim(source.uploadedAt),
      }
    : null;
}

function normalizeRecord(row: Record<string, unknown>): TeamPayoutRecord | null {
  const source = safeObj(row);
  const memberId = safeTrim(source.member_id);
  const periodId = safeTrim(source.periodId);
  if (!memberId || !periodId) {
    /* Legacy cycleKey rows (old active/archived design) are dropped; they
       carried no period breakdown and cannot be mapped 1:1. */
    return null;
  }
  const statusRaw = safeTrim(source.status);
  const legacyStage = safeTrim(source.stage);
  const status = (TEAM_PAYOUT_STEPS.find((step) => step.key === statusRaw)?.key ??
    (legacyStage === 'payment_issued'
      ? 'issued'
      : legacyStage === 'payout_requested'
        ? 'requested'
        : legacyStage === 'ready_for_request'
          ? 'ready'
          : legacyStage === 'funds_processing'
            ? 'processing'
            : 'unrequested')) as TeamPayoutStage;
  return {
    id: safeTrim(source.id) || periodId + '-' + memberId,
    member_id: memberId,
    periodId,
    payType: (safeTrim(source.payType) || 'fixed') as PayStructure['type'],
    periodFrom: safeTrim(source.periodFrom),
    periodTo: safeTrim(source.periodTo),
    status,
    amount: Number(source.amount) || 0,
    manualHours: source.manualHours === null ? null : Number(source.manualHours) || null,
    manualGross: source.manualGross === null ? null : Number(source.manualGross) || null,
    snapshotRate: source.snapshotRate === null || source.snapshotRate === undefined ? null : Number(source.snapshotRate) || 0,
    snapshotHours: source.snapshotHours === null || source.snapshotHours === undefined ? null : Number(source.snapshotHours) || 0,
    snapshotGross: source.snapshotGross === null || source.snapshotGross === undefined ? null : Number(source.snapshotGross) || 0,
    snapshotCommissionPct: source.snapshotCommissionPct === null || source.snapshotCommissionPct === undefined ? null : Number(source.snapshotCommissionPct) || 0,
    lockedAmount: source.lockedAmount === null || source.lockedAmount === undefined ? null : Number(source.lockedAmount) || 0,
    requestedRateSummary: safeTrim(source.requestedRateSummary),
    method: safeTrim(source.method) || 'Bank Transfer / IBAN',
    requestedAt: safeTrim(source.requestedAt),
    issuedAt: safeTrim(source.issuedAt),
    receiptRef: safeTrim(source.receiptRef),
    receiptNote: safeTrim(source.receiptNote),
    proof: normalizeProof(source.proof, 'payment-proof'),
    proofTx: normalizeProof(source.proofTx, 'transaction-proof'),
    updated_at: safeTrim(source.updated_at),
  };
}

export function allTeamPayoutRecords(): TeamPayoutRecord[] {
  return readTable<Record<string, unknown>>('team_payouts')
    .map(normalizeRecord)
    .filter((row): row is TeamPayoutRecord => row !== null);
}

function persist(rows: TeamPayoutRecord[]): void {
  writeTable('team_payouts', rows as unknown as Record<string, unknown>[]);
}

export function findTeamPayoutRecord(memberId: string, periodId: string): TeamPayoutRecord | null {
  return (
    allTeamPayoutRecords().find(
      (row) => row.member_id === memberId && row.periodId === periodId
    ) ?? null
  );
}

/* ---------- Derived hours / gross inside a period ---------- */

function shiftHours(start: string, end: string): number {
  const [sh, sm] = safeTrim(start).split(':').map(Number);
  const [eh, em] = safeTrim(end).split(':').map(Number);
  const mins = (eh || 0) * 60 + (em || 0) - ((sh || 0) * 60 + (sm || 0));
  return mins > 0 ? mins / 60 : 0;
}

/* Hours worked from the member's own shift check-in/out logs within range
   (inclusive of both endpoints). Cancelled shifts never count. */
export function derivedHoursInPeriod(member: TeamOnboardingRecord, fromIso: string, toIso: string): number {
  if (!fromIso || !toIso) return 0;
  return loadTeamShifts(member)
    .filter((shift) => shift.status !== 'Cancelled')
    .filter((shift) => {
      const checkIn = safeTrim(shift.checkInAt);
      const shiftDate = safeTrim(shift.date);
      /* Prefer the actual check-in timestamp's date; fall back to the
         scheduled shift date for shifts that were logged without check-in. */
      const dayIso = checkIn.slice(0, 10) || shiftDate;
      return dayIso >= fromIso && dayIso <= toIso;
    })
    .reduce((sum, shift) => sum + shiftHours(shift.start, shift.end), 0);
}

/* Covered-stream hours: for every Completed streaming shift in range where
   the member is the FINAL confirmed assignee for a role, credit that shift's
   duration to the covering member — so a 1-click cover change automatically
   moves the paid hours (and the original default member is not double-paid). */
export function coveredHoursInPeriod(member: TeamOnboardingRecord, fromIso: string, toIso: string): number {
  if (!fromIso || !toIso) return 0;
  let hours = 0;
  for (const raw of readTable<Record<string, unknown>>('schedule_shifts')) {
    const row = safeObj(raw);
    const dayIso = safeTrim(row.shift_date);
    if (dayIso < fromIso || dayIso > toIso) continue;
    if (safeTrim(row.status) !== 'Completed') continue;
    if (!member.id) continue;
    const slots = assignmentsOfRowSafe(row);
    /* The member is paid for this shift when any role's final confirmed
       assignee is them. Shifts the member covers in addition to their own
       check-in logs add extraHours on the slot when set. */
    if (slots.some((slot) => slot.status === 'confirmed' && slot.assignedMemberId === member.id)) {
      hours += shiftHours(safeTrim(row.start_time), safeTrim(row.end_time));
      for (const slot of slots) {
        if (slot.status === 'confirmed' && slot.assignedMemberId === member.id && slot.extraHours) {
          hours += slot.extraHours;
        }
      }
    }
  }
  return hours;
}

/* Gross generated from completed stream/session revenue entries of the
   member's assigned models within range. */
export function derivedGrossInPeriod(member: TeamOnboardingRecord, fromIso: string, toIso: string): number {
  if (!fromIso || !toIso) return 0;
  const assigned = new Set(
    (member.assignedModels ?? []).map((id) => safeTrim(id)).filter(Boolean)
  );
  return readTable<Record<string, unknown>>('revenue_entries')
    .map((row) => safeObj(row))
    .filter((row) => assigned.has(safeTrim(row.creator_id)))
    .filter((row) => {
      const dayIso = safeTrim(row.entry_date).slice(0, 10);
      return dayIso >= fromIso && dayIso <= toIso;
    })
    .reduce((sum, row) => sum + (Number(row.gross_usd) || 0), 0);
}

/* ---------- Itemized period math from the member's CURRENT pay config ---------- */

export interface PeriodBreakdown {
  hours: number;
  gross: number;
  hourlyRate: number;
  commissionPct: number;
  basePay: number;
  commissionPay: number;
  total: number;
  /** Itemized basis line, e.g. "24h × $12/h + 5% of $6,875.00". */
  basis: string;
  /** Current pay-structure summary, for rate-change detection. */
  rateSummary: string;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function periodBreakdown(
  member: TeamOnboardingRecord,
  record: Pick<TeamPayoutRecord, 'periodFrom' | 'periodTo' | 'manualHours' | 'manualGross'>,
  pay: PayStructure | null
): PeriodBreakdown {
  const empty: PeriodBreakdown = {
    hours: 0,
    gross: 0,
    hourlyRate: 0,
    commissionPct: 0,
    basePay: 0,
    commissionPay: 0,
    total: 0,
    basis: 'No pay structure set',
    rateSummary: paySummary(pay),
  };
  if (!pay) return empty;

  const fromIso = record.periodFrom;
  const toIso = record.periodTo;
  const hours = record.manualHours !== null ? record.manualHours : derivedHoursInPeriod(member, fromIso, toIso) + coveredHoursInPeriod(member, fromIso, toIso);
  const gross = record.manualGross !== null ? record.manualGross : derivedGrossInPeriod(member, fromIso, toIso);

  const usesHourly = pay.type === 'hourly' || pay.type === 'hourly_percentage';
  const usesCommission = pay.type === 'percentage' || pay.type === 'hourly_percentage';
  const usesFlat = pay.type === 'fixed';

  const hourlyRate = usesHourly ? pay.hourlyRate || 0 : 0;
  const commissionPct = usesCommission ? pay.commissionPct || 0 : 0;
  const basePay = usesHourly ? round2(hours * hourlyRate) : 0;
  const commissionPay = usesCommission ? round2(gross * (commissionPct / 100)) : 0;
  /* Flat fee only applies once per fixed billing cycle. */
  const flatPay = usesFlat ? pay.flatFee || 0 : 0;
  const total = usesFlat ? round2(flatPay) : round2(basePay + commissionPay);

  const parts: string[] = [];
  if (usesHourly) parts.push(Math.round(hours * 10) / 10 + 'h × ' + fmtUsd(hourlyRate) + '/h');
  if (usesCommission) parts.push(commissionPct + '% of ' + fmtUsd(gross) + ' gross');
  if (usesFlat) parts.push(fmtUsd(flatPay) + ' ' + (safeTrim(pay.flatPeriod) || 'per month'));

  return {
    hours,
    gross,
    hourlyRate,
    commissionPct,
    basePay,
    commissionPay,
    total,
    basis: parts.join(' + ') || 'No pay basis configured',
    rateSummary: paySummary(pay),
  };
}

/* ---------- Canonical record creation / stage transitions ---------- */

function newRecordId(): string {
  return 'tp-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

/* Create or reset a period record at a given starting stage, with the amount
   derived from the member's current pay config. Used by the admin workflow
   buttons. */
function upsertPeriodRecord(
  member: TeamOnboardingRecord,
  pay: PayStructure | null,
  periodId: string,
  payType: PayStructure['type'],
  fromIso: string,
  toIso: string,
  status: TeamPayoutStage
): TeamPayoutRecord | null {
  const rows = allTeamPayoutRecords();
  const idx = rows.findIndex((row) => row.member_id === member.id && row.periodId === periodId);
  if (idx >= 0) {
    const existing = rows[idx];
    if (existing.status === 'issued') return existing;
    const breakdown = periodBreakdown(member, existing, pay);
    rows[idx] = {
      ...existing,
      status,
      amount: breakdown.total,
      updated_at: new Date().toISOString(),
    };
    persist(rows);
    return rows[idx];
  }
  const fresh: TeamPayoutRecord = {
    id: newRecordId(),
    member_id: member.id,
    periodId,
    payType,
    periodFrom: fromIso,
    periodTo: toIso,
    status,
    amount: periodBreakdown(member, { periodFrom: fromIso, periodTo: toIso, manualHours: null, manualGross: null }, pay).total,
    manualHours: null,
    manualGross: null,
    snapshotRate: null,
    snapshotHours: null,
    snapshotGross: null,
    snapshotCommissionPct: null,
    lockedAmount: null,
    requestedRateSummary: '',
    method: 'Bank Transfer / IBAN',
    requestedAt: '',
    issuedAt: '',
    receiptRef: '',
    receiptNote: '',
    proof: null,
    proofTx: null,
    updated_at: new Date().toISOString(),
  };
  rows.push(fresh);
  persist(rows);
  return fresh;
}

function sandboxGuard(member: TeamOnboardingRecord | null): member is TeamOnboardingRecord {
  return !!member && !member.id.startsWith('sandbox-team-');
}

/* ---------- Admin workflow actions (Team Payouts panel) ---------- */

/* Mark Processing on a period. Fixed pay derives its calendar-month period
   automatically; hourly/percentage periods are created by the panel with a
   picked From–To range via startRangePeriod. */
export function markTeamPayoutProcessing(
  member: TeamOnboardingRecord | null,
  periodId: string,
  payType: PayStructure['type'],
  fromIso: string,
  toIso: string
): boolean {
  if (!sandboxGuard(member)) return false;
  return upsertPeriodRecord(member, member.pay, periodId, payType, fromIso, toIso, 'processing') !== null;
}

/* Create a new admin-picked dd/mm/yyyy From–To period (hourly / percentage /
   hourly+percentage) directly in the Processing stage. */
export function startRangePeriod(
  member: TeamOnboardingRecord | null,
  fromIso: string,
  toIso: string
): TeamPayoutRecord | null {
  if (!sandboxGuard(member)) return null;
  if (!fromIso || !toIso || fromIso > toIso) return null;
  const payType = member.pay?.type ?? 'hourly';
  return upsertPeriodRecord(
    member,
    member.pay,
    rangePeriodId(fromIso, toIso),
    payType,
    fromIso,
    toIso,
    'processing'
  );
}

/* Advance a period one workflow step: processing → ready → requested.
   'requested' stores the pay summary at request time for change detection. */
export function advanceTeamPayoutStage(member: TeamOnboardingRecord | null, periodId: string): boolean {
  if (!sandboxGuard(member)) return false;
  const rows = allTeamPayoutRecords();
  const idx = rows.findIndex((row) => row.member_id === member.id && row.periodId === periodId);
  if (idx < 0) return false;
  const record = rows[idx];
  if (record.status === 'issued') return false;
  const nextStatus: TeamPayoutStage =
    record.status === 'unrequested' ? 'processing' : record.status === 'processing' ? 'ready' : 'requested';
  const patch: Partial<TeamPayoutRecord> = { status: nextStatus, updated_at: new Date().toISOString() };
  if (nextStatus === 'requested') {
    patch.requestedAt = todayDdMmYyyy();
    patch.requestedRateSummary = paySummary(member.pay);
    const breakdown = periodBreakdown(member, record, member.pay);
    patch.amount = breakdown.total;
  } else {
    const breakdown = periodBreakdown(member, record, member.pay);
    patch.amount = breakdown.total;
    patch.requestedAt = '';
    patch.requestedRateSummary = '';
  }
  rows[idx] = { ...record, ...patch };
  persist(rows);
  return true;
}

/* Admin "Mark as Requested" straight from Unrequested (where applicable). */
export function markTeamPayoutRequested(member: TeamOnboardingRecord | null, periodId: string): boolean {
  if (!sandboxGuard(member)) return false;
  const rows = allTeamPayoutRecords();
  const idx = rows.findIndex((row) => row.member_id === member.id && row.periodId === periodId);
  if (idx < 0) return false;
  if (rows[idx].status === 'issued' || rows[idx].status === 'requested') return false;
  const breakdown = periodBreakdown(member, rows[idx], member.pay);
  rows[idx] = {
    ...rows[idx],
    status: 'requested',
    amount: breakdown.total,
    requestedAt: todayDdMmYyyy(),
    requestedRateSummary: paySummary(member.pay),
    updated_at: new Date().toISOString(),
  };
  persist(rows);
  return true;
}

/* Issue Payment with receipt proof: freezes rate/hours/gross snapshot and the
   locked amount so future pay raises never mutate this record. */
export function issueTeamPayout(
  member: TeamOnboardingRecord | null,
  periodId: string,
  method: string,
  receiptRef: string,
  receiptNote: string,
  proof: ProofAttachment | null,
  proofTx: ProofAttachment | null
): boolean {
  if (!sandboxGuard(member)) return false;
  const rows = allTeamPayoutRecords();
  const idx = rows.findIndex((row) => row.member_id === member.id && row.periodId === periodId);
  if (idx < 0) return false;
  const record = rows[idx];
  const pay = member.pay;
  const breakdown = periodBreakdown(member, record, pay);
  rows[idx] = {
    ...record,
    status: 'issued',
    method: safeTrim(method) || record.method,
    requestedAt: record.requestedAt || todayDdMmYyyy(),
    issuedAt: todayDdMmYyyy(),
    receiptRef: safeTrim(receiptRef),
    receiptNote: safeTrim(receiptNote),
    proof,
    proofTx,
    snapshotRate: breakdown.hourlyRate,
    snapshotHours: breakdown.hours,
    snapshotGross: breakdown.gross,
    snapshotCommissionPct: breakdown.commissionPct,
    lockedAmount: breakdown.total,
    amount: breakdown.total,
    updated_at: new Date().toISOString(),
  };
  persist(rows);
  return true;
}

/* Manual admin override of hours / gross for testing and adjustments.
   Blocked once issued — issued records are immutable. */
export function adjustTeamPayoutHoursGross(
  member: TeamOnboardingRecord | null,
  periodId: string,
  hours: number | null,
  gross: number | null
): boolean {
  if (!sandboxGuard(member)) return false;
  const rows = allTeamPayoutRecords();
  const idx = rows.findIndex((row) => row.member_id === member.id && row.periodId === periodId);
  if (idx < 0 || rows[idx].status === 'issued') return false;
  const record = rows[idx];
  const breakdown = periodBreakdown(
    member,
    { ...record, manualHours: hours, manualGross: gross },
    member.pay
  );
  rows[idx] = {
    ...record,
    manualHours: hours,
    manualGross: gross,
    amount: breakdown.total,
    updated_at: new Date().toISOString(),
  };
  persist(rows);
  return true;
}

/* Clear a manual override back to derived-from-logs values. */
export function clearTeamPayoutOverride(member: TeamOnboardingRecord | null, periodId: string): boolean {
  return adjustTeamPayoutHoursGross(member, periodId, null, null);
}

/* Re-pick the From–To range on an existing non-issued period (the "Select
   Dates" pill on a range card). The canonical record keeps its identity and
   overrides; the amount recomputes from the new range. */
export function changeTeamPayoutPeriod(
  member: TeamOnboardingRecord | null,
  periodId: string,
  fromIso: string,
  toIso: string
): boolean {
  if (!sandboxGuard(member)) return false;
  if (!fromIso || !toIso || fromIso > toIso) return false;
  const rows = allTeamPayoutRecords();
  const idx = rows.findIndex((row) => row.member_id === member.id && row.periodId === periodId);
  if (idx < 0 || rows[idx].status === 'issued') return false;
  const record = rows[idx];
  const breakdown = periodBreakdown(member, { ...record, periodFrom: fromIso, periodTo: toIso }, member.pay);
  rows[idx] = {
    ...record,
    periodId: rangePeriodId(fromIso, toIso),
    payType: member.pay?.type ?? record.payType,
    periodFrom: fromIso,
    periodTo: toIso,
    amount: breakdown.total,
    updated_at: new Date().toISOString(),
  };
  persist(rows);
  return true;
}

/* Live recalc from the member's CURRENT pay config. Only touches
   unrequested / processing / ready records; requested keeps its amount until
   an explicit recalculate; issued is immutable. Runs whenever the panel
   loads or any snapshot change fires. */
export function recalcUnissuedTeamPayouts(): void {
  const rows = allTeamPayoutRecords();
  let changed = false;
  for (const member of loadTeamRecords()) {
    if (member.status !== 'approved' || member.id.startsWith('sandbox-team-')) continue;
    for (let idx = 0; idx < rows.length; idx++) {
      const record = rows[idx];
      if (record.member_id !== member.id) continue;
      if (record.status !== 'unrequested' && record.status !== 'processing' && record.status !== 'ready') continue;
      const breakdown = periodBreakdown(member, record, member.pay);
      if (record.amount !== breakdown.total) {
        rows[idx] = { ...record, amount: breakdown.total, updated_at: new Date().toISOString() };
        changed = true;
      }
    }
  }
  if (changed) persist(rows);
}

/* Has the member's current pay structure changed since the request? */
export function rateChangedSinceRequest(record: TeamPayoutRecord, member: TeamOnboardingRecord | null): boolean {
  if (record.status !== 'requested' || !record.requestedRateSummary) return false;
  return paySummary(member?.pay ?? null) !== record.requestedRateSummary;
}

/* Explicit recalculate of a requested period at the member's current rates
   (the "Rate changed since request — Recalculate" button). */
export function recalcRequestedTeamPayout(member: TeamOnboardingRecord | null, periodId: string): boolean {
  if (!sandboxGuard(member)) return false;
  const rows = allTeamPayoutRecords();
  const idx = rows.findIndex((row) => row.member_id === member.id && row.periodId === periodId);
  if (idx < 0 || rows[idx].status !== 'requested') return false;
  const breakdown = periodBreakdown(member, rows[idx], member.pay);
  rows[idx] = {
    ...rows[idx],
    amount: breakdown.total,
    requestedRateSummary: paySummary(member.pay),
    updated_at: new Date().toISOString(),
  };
  persist(rows);
  return true;
}

/* ---------- Team-side view (Team → My Earnings & Payouts) ---------- */

export interface TeamPayoutView {
  sandbox: boolean;
  pay: PayStructure | null;
  payBadge: string;
  /** Current calendar-month cycle key (fixed pay) — informational only. */
  cycleKey: string;
  cycleLabel: string;
  /** Active period record in the unified 5-step workflow, if any. */
  activePeriod: TeamPayoutRecord | null;
  activeBreakdown: PeriodBreakdown | null;
  stage: TeamPayoutStage;
  requestedAt: string;
  canRequest: boolean;
  lifetimePaid: number;
  history: TeamPayoutRecord[];
}

/* Sandbox read-time preview figures — never persisted. */
function sandboxPayPreview(member: TeamOnboardingRecord): { pay: PayStructure; amount: number; lifetime: number; history: TeamPayoutRecord[] } {
  const role = member.roles[0] ?? 'Account Manager';
  const payFor = (type: PayStructure['type'], hourlyRate: number, commissionPct: number, flatFee: number): PayStructure => ({
    type,
    hourlyRate,
    commissionPct,
    flatFee,
    flatPeriod: 'per month',
    currency: 'USD',
    notes: 'Sandbox preview pay structure',
  });
  const historyEntry = (id: string, amount: number, method: string): TeamPayoutRecord => ({
    id,
    member_id: member.id,
    periodId: 'sandbox:' + id,
    payType: 'fixed',
    periodFrom: '',
    periodTo: '',
    status: 'issued',
    amount,
    manualHours: null,
    manualGross: null,
    snapshotRate: null,
    snapshotHours: null,
    snapshotGross: null,
    snapshotCommissionPct: null,
    lockedAmount: amount,
    requestedRateSummary: '',
    method,
    requestedAt: '02/12/2026',
    issuedAt: '05/12/2026',
    receiptRef: '',
    receiptNote: '',
    proof: null,
    proofTx: null,
    updated_at: '',
  });

  if (role === 'Stream Chatter') {
    return { pay: payFor('percentage', 0, 6, 0), amount: 412.5, lifetime: 3125, history: [historyEntry('sb-1', 1050, 'Bank Transfer / IBAN'), historyEntry('sb-2', 982.5, 'Revolut'), historyEntry('sb-3', 1092.5, 'Crypto USDT')] };
  }
  if (role === 'Off-Platform Chatter') {
    return { pay: payFor('percentage', 0, 5, 0), amount: 380, lifetime: 2410, history: [historyEntry('sb-1', 810, 'Paxum'), historyEntry('sb-2', 795, 'Bank Transfer / IBAN'), historyEntry('sb-3', 805, 'Paxum')] };
  }
  if (role === 'Personal Coach') {
    return { pay: payFor('fixed', 0, 0, 600), amount: 600, lifetime: 4200, history: [historyEntry('sb-1', 600, 'Bank Transfer / IBAN'), historyEntry('sb-2', 600, 'Bank Transfer / IBAN'), historyEntry('sb-3', 600, 'Revolut'), historyEntry('sb-4', 600, 'Bank Transfer / IBAN')] };
  }
  if (role === 'Profile Operator') {
    return { pay: payFor('fixed', 0, 0, 550), amount: 550, lifetime: 3850, history: [historyEntry('sb-1', 550, 'Crypto USDT'), historyEntry('sb-2', 550, 'Crypto USDT'), historyEntry('sb-3', 550, 'Bank Transfer / IBAN')] };
  }
  if (role === 'Tech Support') {
    return { pay: payFor('hourly', 22, 0, 0), amount: 1144, lifetime: 5060, history: [historyEntry('sb-1', 1727, 'Bank Transfer / IBAN'), historyEntry('sb-2', 1562, 'Bank Transfer / IBAN'), historyEntry('sb-3', 1627, 'Revolut')] };
  }
  return { pay: payFor('hourly', 18, 0, 0), amount: 693, lifetime: 2340, history: [historyEntry('sb-1', 720, 'Bank Transfer / IBAN'), historyEntry('sb-2', 675, 'Revolut'), historyEntry('sb-3', 945, 'Bank Transfer / IBAN')] };
}

/* The member's active period: for fixed pay, the current calendar-month
   cycle; for hourly/percentage, the newest non-issued From–To period. */
function activePeriodFor(member: TeamOnboardingRecord): { record: TeamPayoutRecord | null; breakdown: PeriodBreakdown | null } {
  const records = allTeamPayoutRecords().filter((row) => row.member_id === member.id);
  const nonIssued = records
    .filter((row) => row.status !== 'issued')
    .sort((a, b) => b.periodFrom.localeCompare(a.periodFrom));
  if (nonIssued.length === 0) return { record: null, breakdown: null };
  const record = nonIssued[0];
  return { record, breakdown: periodBreakdown(member, record, member.pay) };
}

export function loadTeamPayoutView(member: TeamOnboardingRecord | null): TeamPayoutView | null {
  if (!member || member.status !== 'approved') return null;
  const cycleKey = cycleKeyOf();
  const pay = member.pay;

  if (member.id.startsWith('sandbox-team-')) {
    const preview = sandboxPayPreview(member);
    const stage: TeamPayoutStage = 'ready';
    return {
      sandbox: true,
      pay: preview.pay,
      payBadge: paySummary(preview.pay),
      cycleKey,
      cycleLabel: cycleLabelOfCycleKey(cycleKey),
      activePeriod: null,
      activeBreakdown: null,
      stage,
      requestedAt: '',
      canRequest: true,
      lifetimePaid: preview.lifetime,
      history: preview.history,
    };
  }

  const records = allTeamPayoutRecords().filter((row) => row.member_id === member.id);
  const { record, breakdown } = activePeriodFor(member);
  const stage: TeamPayoutStage = record
    ? record.status
    : 'unrequested';
  const history = records
    .filter((row) => row.status === 'issued')
    .sort((a, b) => (b.issuedAt || b.periodTo).localeCompare(a.issuedAt || a.periodTo));

  return {
    sandbox: false,
    pay,
    payBadge: paySummary(pay),
    cycleKey,
    cycleLabel: cycleLabelOfCycleKey(cycleKey),
    activePeriod: record,
    activeBreakdown: breakdown,
    stage,
    requestedAt: record?.requestedAt ?? '',
    canRequest: stage === 'ready' && (breakdown?.total ?? 0) > 0,
    lifetimePaid: history.reduce((sum, row) => sum + (row.lockedAmount ?? row.amount), 0),
    history,
  };
}

export function cycleLabelOfCycleKey(cycleKey: string): string {
  const [y, m] = cycleKey.split('-').map(Number);
  if (!y || !m) return cycleKey;
  return fmtDdMmYyyy(y + '-' + String(m).padStart(2, '0') + '-01').slice(3) + ' cycle';
}

/* ---------- Member action: request payout ---------- */

export function requestTeamPayout(member: TeamOnboardingRecord | null, periodId: string | null): boolean {
  if (!sandboxGuard(member)) return false;
  const rows = allTeamPayoutRecords();
  let idx: number;
  if (periodId) {
    idx = rows.findIndex((row) => row.member_id === member.id && row.periodId === periodId);
  } else {
    const nonIssued = rows
      .filter((row) => row.member_id === member.id && row.status !== 'issued')
      .sort((a, b) => b.periodFrom.localeCompare(a.periodFrom));
    if (nonIssued.length === 0) return false;
    idx = rows.findIndex((row) => row.id === nonIssued[0].id);
  }
  if (idx < 0) return false;
  if (rows[idx].status !== 'ready') return false;
  const breakdown = periodBreakdown(member, rows[idx], member.pay);
  if (breakdown.total <= 0) return false;
  rows[idx] = {
    ...rows[idx],
    status: 'requested',
    amount: breakdown.total,
    requestedAt: todayDdMmYyyy(),
    requestedRateSummary: paySummary(member.pay),
    updated_at: new Date().toISOString(),
  };
  persist(rows);
  return true;
}

export function payBadgeFor(member: TeamOnboardingRecord): string {
  return paySummary(member.pay);
}
