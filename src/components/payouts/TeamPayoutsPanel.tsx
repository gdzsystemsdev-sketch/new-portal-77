/* Admin Team Payouts (canonical ledger UI). 100% local: reads/writes the
   shared snapshot store (team_payouts) — one record per member + period with
   a unified 5-step status, read by both this panel and the member's own My
   Earnings & Payouts page. Member Header Row + per-period payout cards,
   mirroring the Model Payouts card aesthetic. Zero Supabase, zero network. */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { BadgeCheck, BadgeDollarSign, Banknote, CalendarRange, Clock, FileDown, Lock, CirclePlay as PlayCircle, Plus, RefreshCcw, Send, SlidersHorizontal, Users, Wallet, X } from 'lucide-react';
import DateRangeFilter, { fmtRangeLabel, type PayoutDateRange } from '@/components/payouts/DateRangeFilter';
import IssuePaymentModal from '@/components/payouts/IssuePaymentModal';
import { ProofBadges, ProofLightbox } from '@/components/payouts/ProofUploadSlot';
import { subscribe } from '@/lib/snapshotStore';
import {
  loadTeamRecords,
  paySummary,
  TEAM_ROLES,
  type PayStructure,
  type TeamOnboardingRecord,
  type TeamRole,
} from '@/lib/teamOnboarding';
import {
  TEAM_STAGE_LABEL,
  TEAM_STAGE_PILL,
  allTeamPayoutRecords,
  advanceTeamPayoutStage,
  adjustTeamPayoutHoursGross,
  changeTeamPayoutPeriod,
  clearTeamPayoutOverride,
  cycleKeyOf,
  fixedCycleRange,
  fixedPeriodId,
  fmtUsd,
  issueTeamPayout,
  markTeamPayoutProcessing,
  markTeamPayoutRequested,
  periodBreakdown,
  periodLabelOf,
  rateChangedSinceRequest,
  recalcRequestedTeamPayout,
  recalcUnissuedTeamPayouts,
  startRangePeriod,
  type TeamPayoutRecord,
} from '@/lib/teamPayouts';
import { ddMmYyyyToIso, isoToDdMmYyyy } from '@/lib/payouts';
import { loadPayoutMethodConfig } from '@/lib/payoutMethod';
import type { ProofAttachment } from '@/lib/proofScreenshot';

type RoleFilter = 'all' | TeamRole;

const ROLE_PLURAL: Record<TeamRole, string> = {
  'Account Manager': 'Account Managers',
  'Stream Chatter': 'Stream Chatters',
  'Off-Platform Chatter': 'Off-Platform Chatters',
  'Personal Coach': 'Personal Coaches',
  'Profile Operator': 'Profile Operators',
  'Tech Support': 'Tech Support',
};

const ROLE_FILTERS: { key: RoleFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  ...TEAM_ROLES.map((role) => ({ key: role as RoleFilter, label: ROLE_PLURAL[role] })),
];

const PRIMARY_BTN =
  'inline-flex items-center gap-1.5 rounded-lg bg-[#FF1493] px-3.5 py-2 text-xs font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40';
const SECONDARY_BTN =
  'inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#111111] px-3.5 py-2 text-xs text-white transition-colors hover:border-[#FF1493]/50 hover:text-[#FF1493] disabled:cursor-not-allowed disabled:opacity-40';
const GHOST_NOTE =
  'inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/40 px-3.5 py-2 text-xs text-[#888888]';
const ADJUST_BTN =
  'inline-flex items-center gap-1.5 rounded-lg border border-dashed border-white/25 bg-black/40 px-3 py-1.5 text-[11px] text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white';

const PAY_TYPE_LABEL: Record<PayStructure['type'], string> = {
  fixed: 'Fixed',
  hourly: 'Hourly Only',
  percentage: 'Percentage Only',
  hourly_percentage: 'Hourly + Percentage',
};

interface TeamMember {
  id: string;
  fullName: string;
  location: string;
  timezone: string;
  roles: string[];
  requestedRole: TeamRole | '';
  status: string;
  pay: PayStructure | null;
  sandbox: boolean;
  record: TeamOnboardingRecord;
}

function loadMembers(): TeamMember[] {
  return loadTeamRecords()
    .filter((member) => member.id)
    .map((member) => ({
      id: member.id,
      fullName: member.fullName,
      location: member.location,
      timezone: member.timezone,
      roles: member.roles,
      requestedRole: member.requestedRole,
      status: member.status,
      pay: member.pay,
      sandbox: member.id.startsWith('sandbox-team-'),
      record: member,
    }));
}

/* ---------- "Select Dates" dark-mode picker (dd/mm/yyyy From–To) ---------- */

function PeriodDatePicker({
  title,
  initialFrom,
  initialTo,
  onSave,
  onClose,
}: {
  title: string;
  initialFrom: string;
  initialTo: string;
  onSave: (fromIso: string, toIso: string) => void;
  onClose: () => void;
}) {
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(initialTo);
  const [error, setError] = useState('');

  const save = () => {
    const fromIso = ddMmYyyyToIso(from.trim());
    const toIso = ddMmYyyyToIso(to.trim());
    if (!fromIso || !toIso) {
      setError('Enter both dates as dd/mm/yyyy');
      return;
    }
    if (fromIso > toIso) {
      setError('From must be on or before To');
      return;
    }
    onSave(fromIso, toIso);
  };

  const inputClass =
    'w-full rounded-xl border border-white/15 bg-[#111111] px-4 py-3 text-sm text-white placeholder-[#555555] focus:border-[#FF1493]/60 focus:outline-none';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button aria-label="Close picker" onClick={onClose} className="absolute inset-0 h-full w-full cursor-default bg-black/80 backdrop-blur-sm" />
      <div className="relative w-full max-w-md rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">{title}</h3>
            <p className="mt-1 text-xs text-[#888888]">Payout period, dd/mm/yyyy</p>
          </div>
          <button
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#111111] text-[#888888] hover:text-white"
          >
            <X size={15} />
          </button>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="block">
            <span className="text-[11px] font-bold uppercase tracking-wide text-[#888888]">From</span>
            <input
              type="text"
              inputMode="numeric"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              placeholder="dd/mm/yyyy"
              className={inputClass + ' mt-1.5'}
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-bold uppercase tracking-wide text-[#888888]">To</span>
            <input
              type="text"
              inputMode="numeric"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              placeholder="dd/mm/yyyy"
              className={inputClass + ' mt-1.5'}
            />
          </label>
        </div>
        {error && <p className="mt-3 text-xs text-red-300">{error}</p>}
        <div className="mt-5 flex items-center justify-end gap-2">
          <button type="button" onClick={onClose} className={SECONDARY_BTN}>
            Cancel
          </button>
          <button type="button" onClick={save} className={PRIMARY_BTN}>
            <CalendarRange size={13} /> Save Period
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- "+ Log / Adjust Hours & Gross" modal ---------- */

function AdjustHoursGrossModal({
  initialHours,
  initialGross,
  onSave,
  onClose,
}: {
  initialHours: number | null;
  initialGross: number | null;
  onSave: (hours: number | null, gross: number | null) => void;
  onClose: () => void;
}) {
  const [hours, setHours] = useState(initialHours !== null ? String(initialHours) : '');
  const [gross, setGross] = useState(initialGross !== null ? String(initialGross) : '');

  const inputClass =
    'w-full rounded-xl border border-white/15 bg-[#111111] px-4 py-3 text-sm text-white placeholder-[#555555] focus:border-[#FF1493]/60 focus:outline-none';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button aria-label="Close adjust" onClick={onClose} className="absolute inset-0 h-full w-full cursor-default bg-black/80 backdrop-blur-sm" />
      <div className="relative w-full max-w-md rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Log / Adjust Hours &amp; Gross</h3>
            <p className="mt-1 text-xs text-[#888888]">Overrides derived values for this period — useful for testing before any live stream.</p>
          </div>
          <button
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#111111] text-[#888888] hover:text-white"
          >
            <X size={15} />
          </button>
        </div>
        <div className="mt-4 space-y-4">
          <label className="block">
            <span className="text-[11px] font-bold uppercase tracking-wide text-[#888888]">Hours Worked</span>
            <input
              type="number"
              min="0"
              step="0.25"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
              placeholder="Leave blank to derive from shift logs"
              className={inputClass + ' mt-1.5'}
            />
          </label>
          <label className="block">
            <span className="text-[11px] font-bold uppercase tracking-wide text-[#888888]">Gross Generated (USD)</span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={gross}
              onChange={(e) => setGross(e.target.value)}
              placeholder="Leave blank to derive from revenue entries"
              className={inputClass + ' mt-1.5'}
            />
          </label>
        </div>
        <div className="mt-5 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onSave(null, null)}
            className={SECONDARY_BTN}
            title="Clear overrides and derive from logs again"
          >
            Use Derived Values
          </button>
          <button
            type="button"
            onClick={() => {
              const h = hours.trim() === '' ? null : Math.max(0, Number(hours) || 0);
              const g = gross.trim() === '' ? null : Math.max(0, Number(gross) || 0);
              onSave(h, g);
            }}
            className={PRIMARY_BTN}
          >
            <SlidersHorizontal size={13} /> Save
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- Stage action controls (exact workflow vocabulary) ---------- */

function periodActions(member: TeamOnboardingRecord, record: TeamPayoutRecord, onIssue: () => void) {
  switch (record.status) {
    case 'unrequested':
      return (
        <button
          type="button"
          onClick={() => advanceTeamPayoutStage(member, record.periodId)}
          className={SECONDARY_BTN}
        >
          <PlayCircle size={13} /> Mark Processing
        </button>
      );
    case 'processing':
      return (
        <button
          type="button"
          onClick={() => advanceTeamPayoutStage(member, record.periodId)}
          className={SECONDARY_BTN}
        >
          <PlayCircle size={13} /> Mark Ready for Request
        </button>
      );
    case 'ready':
      return (
        <>
          <span className={GHOST_NOTE}>
            <Clock size={13} /> Awaiting member request
          </span>
          <button type="button" onClick={() => markTeamPayoutRequested(member, record.periodId)} className={SECONDARY_BTN}>
            <Send size={13} /> Mark as Requested
          </button>
        </>
      );
    case 'requested':
      return (
        <button type="button" onClick={onIssue} className={PRIMARY_BTN}>
          <Banknote size={13} /> Issue Payment
        </button>
      );
    case 'issued':
      return null;
  }
}

/* ---------- Per-period payout card ---------- */

function PeriodCard({
  member,
  record,
  breakdown,
  onIssue,
  onOpenProof,
  onPickDates,
  onAdjust,
}: {
  member: TeamOnboardingRecord;
  record: TeamPayoutRecord;
  breakdown: ReturnType<typeof periodBreakdown>;
  onIssue: () => void;
  onOpenProof: (attachment: ProofAttachment, title: string) => void;
  onPickDates: () => void;
  onAdjust: () => void;
}) {
  const isIssued = record.status === 'issued';
  const isFixed = record.payType === 'fixed';
  const locked = record.status === 'requested' || isIssued;
  const displayAmount = isIssued && record.lockedAmount !== null ? record.lockedAmount : record.amount;
  const rateChanged = rateChangedSinceRequest(record, member);
  const usesHourly = record.payType === 'hourly' || record.payType === 'hourly_percentage';
  const usesCommission = record.payType === 'percentage' || record.payType === 'hourly_percentage';
  const hasOverride = record.manualHours !== null || record.manualGross !== null;
  const label = periodLabelOf(record);

  return (
    <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
      {/* Top row: period pill + status pill */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {isFixed ? (
            <span className="inline-block rounded-full border border-white/10 bg-[#111111] px-3 py-1 text-[10px] text-[#888888]">
              {label}
            </span>
          ) : (
            <button
              type="button"
              title="Click to set the exact payout period"
              onClick={onPickDates}
              className={
                'inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[10px] transition-colors ' +
                (record.periodFrom
                  ? 'border-[#FF1493]/30 bg-[#FF1493]/10 text-[#FF1493] hover:bg-[#FF1493]/20'
                  : 'border-dashed border-white/25 bg-[#111111] text-[#888888] hover:border-[#FF1493]/50 hover:text-white')
              }
            >
              <CalendarRange size={11} /> {label}
            </button>
          )}
          {hasOverride && !isIssued && (
            <span className="ml-2 inline-block rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-300">
              manual values
            </span>
          )}
        </div>
        <span
          className={'inline-block rounded-full border px-3 py-1 text-[10px] font-semibold ' + TEAM_STAGE_PILL[record.status]}
        >
          {TEAM_STAGE_LABEL[record.status]}
        </span>
      </div>

      {/* Itemized breakdown */}
      <div className="mt-4 space-y-1.5 text-xs">
        {usesHourly && (
          <p className="flex items-center justify-between gap-3">
            <span className="text-[#888888]">
              Hours Worked <span className="text-[#666666]">{Math.round(breakdown.hours * 10) / 10}h</span> ×{' '}
              <span className="text-[#666666]">{fmtUsd(breakdown.hourlyRate)}/h</span>
            </span>
            <span className="text-white">{fmtUsd(breakdown.basePay)}</span>
          </p>
        )}
        {usesCommission && (
          <p className="flex items-center justify-between gap-3">
            <span className="text-[#888888]">
              Gross <span className="text-[#666666]">{fmtUsd(breakdown.gross)}</span> ×{' '}
              <span className="text-[#666666]">{breakdown.commissionPct}%</span>
            </span>
            <span className="text-white">{fmtUsd(breakdown.commissionPay)}</span>
          </p>
        )}
        {isFixed && (
          <p className="flex items-center justify-between gap-3">
            <span className="text-[#888888]">{breakdown.basis}</span>
            <span className="text-white">{fmtUsd(breakdown.basePay || breakdown.total)}</span>
          </p>
        )}
        <p className="flex items-center justify-between gap-3 border-t border-white/5 pt-2 text-sm font-semibold">
          <span className="text-[#888888]">Total Net Payout</span>
          <span className="text-[#FF1493]">
            {fmtUsd(displayAmount > 0 ? displayAmount : breakdown.total)}
            {locked && <Lock size={11} className="ml-1.5 inline text-[#888888]" />}
          </span>
        </p>
      </div>

      {record.status === 'requested' && (
        <p className="mt-2 text-[10px] text-[#666666]">Requested {record.requestedAt} — amount locked until issue.</p>
      )}
      {isIssued && (
        <p className="mt-2 text-[10px] text-[#666666]">
          Issued {record.issuedAt} · {record.method}
          {record.snapshotHours !== null && record.snapshotRate !== null && record.snapshotRate > 0
            ? ' · ' + Math.round(record.snapshotHours * 10) / 10 + 'h @ ' + fmtUsd(record.snapshotRate) + '/h'
            : ''}
          {record.snapshotGross !== null && record.snapshotGross > 0 ? ' · ' + fmtUsd(record.snapshotGross) + ' gross' : ''}
        </p>
      )}

      {/* Rate-changed banner (requested only) */}
      {rateChanged && (
        <button
          type="button"
          onClick={() => recalcRequestedTeamPayout(member, record.periodId)}
          className="mt-3 flex w-full items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 px-3.5 py-2.5 text-[11px] text-amber-300 transition-colors hover:bg-amber-400/20"
        >
          <span>Rate changed since request — recalculate at current rates</span>
          <RefreshCcw size={12} />
        </button>
      )}

      {/* Receipt / proof row for issued cards */}
      {isIssued && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <ProofBadges
            payment={record.proof}
            transaction={record.proofTx}
            onOpen={(attachment, title) => onOpenProof(attachment, title)}
          />
          {(record.receiptRef || record.receiptNote) && (
            <span className="inline-flex items-center gap-1 text-[10px] text-[#666666]" title={record.receiptNote}>
              <FileDown size={11} /> {record.receiptRef || 'Note on file'}
            </span>
          )}
        </div>
      )}

      {/* Actions */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {periodActions(member, record, onIssue)}
        {!isIssued && (
          <button type="button" onClick={onAdjust} className={ADJUST_BTN}>
            <SlidersHorizontal size={12} /> Log / Adjust Hours &amp; Gross
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------- Member block: header row + period cards ---------- */

function MemberBlock({
  member,
  cards,
  onIssue,
  onOpenProof,
  onCreatePeriod,
  onEditPeriod,
  onAdjust,
}: {
  member: TeamMember;
  cards: { record: TeamPayoutRecord; breakdown: ReturnType<typeof periodBreakdown> }[];
  onIssue: (record: TeamPayoutRecord) => void;
  onOpenProof: (attachment: ProofAttachment, title: string) => void;
  onCreatePeriod: () => void;
  onEditPeriod: (record: TeamPayoutRecord) => void;
  onAdjust: (record: TeamPayoutRecord) => void;
}) {
  const roles = member.roles.length > 0 ? member.roles : member.requestedRole ? [member.requestedRole] : [];
  const cycleTotal = cards.reduce((sum, card) => {
    const amount =
      card.record.status === 'issued' ? card.record.lockedAmount ?? card.record.amount : card.breakdown.total;
    return sum + amount;
  }, 0);
  const hasFixed = member.pay?.type === 'fixed';
  const currentFixedIssued = hasFixed
    ? cards.some((card) => card.record.payType === 'fixed' && card.record.periodId === fixedPeriodId(cycleKeyOf()) && card.record.status === 'issued')
    : false;

  return (
    <div className="rounded-2xl border border-white/10 bg-[#0A0A0A]">
      {/* Member header row */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 p-5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FF1493]/15 text-base font-semibold text-[#FF1493]">
            {member.fullName.charAt(0).toUpperCase() || '?'}
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-white">{member.fullName || 'Unnamed member'}</p>
            <p className="mt-0.5 text-xs text-[#888888]">
              {member.location || 'Location not set'}
              {member.timezone ? ' · ' + member.timezone : ''}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {roles.map((role) => (
            <span
              key={role}
              className="rounded-full border border-[#FF1493]/40 bg-[#FF1493]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#FF1493]"
            >
              {role}
            </span>
          ))}
          <span className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-white/10 bg-black/40 px-2.5 py-0.5 text-[10px] font-medium text-[#888888]">
            <BadgeCheck size={11} className="shrink-0 text-[#FF1493]" /> {paySummary(member.pay)}
          </span>
          <span className="rounded-full border border-white/10 bg-black/40 px-2.5 py-0.5 text-[10px] font-semibold text-white">
            {fmtUsd(cycleTotal)}
          </span>
        </div>
      </div>

      {/* Period cards */}
      <div className="grid gap-4 p-5 md:grid-cols-2">
        {cards.map((card) => (
          <PeriodCard
            key={card.record.id}
            member={member.record}
            record={card.record}
            breakdown={card.breakdown}
            onIssue={() => onIssue(card.record)}
            onOpenProof={onOpenProof}
            onPickDates={() => onEditPeriod(card.record)}
            onAdjust={() => onAdjust(card.record)}
          />
        ))}
        {!member.sandbox && (!hasFixed || !currentFixedIssued) && (
          <div className="flex min-h-[120px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/10 bg-[#111111] p-5 text-center">
            <p className="text-xs text-[#666666]">
              {hasFixed
                ? 'No payout started for this billing cycle yet'
                : 'No payout period started yet — pick dates to create one'}
            </p>
            <button type="button" onClick={onCreatePeriod} className={SECONDARY_BTN}>
              <Plus size={13} /> {hasFixed ? 'Start Billing Cycle' : 'Select Dates'}
            </button>
          </div>
        )}
        {member.sandbox && cards.length === 0 && (
          <div className="flex min-h-[120px] items-center justify-center rounded-2xl border border-dashed border-white/10 bg-[#111111] p-5 text-center">
            <p className="text-xs text-[#666666]">Sandbox preview — payouts cannot be processed for preview members</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function TeamPayoutsPanel() {
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [dateRange, setDateRange] = useState<PayoutDateRange | null>(null);
  const [issueTarget, setIssueTarget] = useState<{ member: TeamOnboardingRecord; record: TeamPayoutRecord } | null>(null);
  const [proofView, setProofView] = useState<{ attachment: ProofAttachment; title: string } | null>(null);
  const [periodPicker, setPeriodPicker] = useState<{ member: TeamOnboardingRecord; existing: TeamPayoutRecord | null } | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<{ member: TeamOnboardingRecord; record: TeamPayoutRecord } | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const reload = () => {
      recalcUnissuedTeamPayouts();
      setMembers(loadMembers());
      setTick((t) => t + 1);
    };
    reload();
    return subscribe(reload);
  }, []);

  const approved = useMemo(() => members.filter((m) => m.status === 'approved'), [members]);
  const filtered = useMemo(() => {
    if (roleFilter === 'all') return approved;
    return approved.filter((m) => m.roles.includes(roleFilter));
  }, [approved, roleFilter]);

  const counts = useMemo(() => {
    const byRole = (role: TeamRole) => approved.filter((m) => m.roles.includes(role)).length;
    const pending = members.filter((m) => m.status === 'pending').length;
    return { all: approved.length, pending, perRole: TEAM_ROLES.map((role) => ({ role, count: byRole(role) })) };
  }, [members, approved]);

  /* Period cards per member from the canonical ledger. Fixed members get
     their current + past billing cycles; hourly/percentage members get every
     admin-picked From–To period. */
  const cardsByMember = useMemo(() => {
    const map: Record<string, { record: TeamPayoutRecord; breakdown: ReturnType<typeof periodBreakdown> }[]> = {};
    for (const member of approved) {
      const records = allTeamPayoutRecords()
        .filter((record) => record.member_id === member.id)
        .filter((record) => {
          if (!dateRange) return true;
          return record.periodTo >= dateRange.start && record.periodFrom <= dateRange.end;
        })
        .sort((a, b) => b.periodFrom.localeCompare(a.periodFrom));
      map[member.id] = records.map((record) => ({
        record,
        breakdown: periodBreakdown(member.record, record, member.pay),
      }));
    }
    return map;
  }, [approved, dateRange, tick]);

  const totals = useMemo(() => {
    let current = 0;
    let requested = 0;
    let issued = 0;
    for (const member of approved) {
      for (const card of cardsByMember[member.id] ?? []) {
        const amount =
          card.record.status === 'issued' ? card.record.lockedAmount ?? card.record.amount : card.breakdown.total;
        if (card.record.status === 'issued') issued += amount;
        else if (card.record.status === 'requested') requested += amount;
        current += amount;
      }
    }
    return { current, requested, issued };
  }, [approved, cardsByMember]);

  const kpis = [
    { label: 'TEAM MEMBERS', value: String(approved.length), note: 'Approved & active', icon: Users },
    { label: 'PERIOD TOTALS', value: fmtUsd(totals.current), note: dateRange ? fmtRangeLabel(dateRange) : 'All Time', icon: Wallet },
    { label: 'REQUESTED', value: fmtUsd(totals.requested), note: 'Awaiting payment', icon: Clock },
    { label: 'ISSUED', value: fmtUsd(totals.issued), note: 'Locked at issue', icon: BadgeDollarSign },
  ];

  return (
    <div>
      {/* Date range filter — same calendar as Model Payouts */}
      <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-xs font-medium uppercase tracking-wide text-[#888888]">Date Range / Period</h3>
            {dateRange && (
              <span className="rounded-full border border-[#FF1493]/30 bg-[#FF1493]/10 px-3 py-1 text-[10px] text-[#FF1493]">
                {fmtRangeLabel(dateRange)}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <DateRangeFilter range={dateRange} onRangeChange={setDateRange} />
            {dateRange && (
              <button
                type="button"
                onClick={() => setDateRange(null)}
                className="rounded-full border border-white/10 bg-black/40 px-4 py-1.5 text-xs text-[#888888] transition-colors hover:border-white/25 hover:text-white"
              >
                All Time (Clear Range)
              </button>
            )}
          </div>
        </div>

        <div className="mt-6">
          <h3 className="text-xs font-medium uppercase tracking-wide text-[#888888]">Team Role</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {ROLE_FILTERS.map(({ key, label }) => {
              const count = key === 'all' ? counts.all : counts.perRole.find((r) => r.role === key)?.count ?? 0;
              return (
                <button
                  key={key}
                  onClick={() => setRoleFilter(key)}
                  className={
                    'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                    (roleFilter === key
                      ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                      : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
                  }
                >
                  {label}
                  {count > 0 && <span className="ml-1.5 text-[10px] opacity-70">{count}</span>}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div key={kpi.label} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
              <p className="flex items-center gap-1.5 text-[11px] tracking-wide text-[#888888]">
                <Icon size={12} className="text-[#FF1493]" /> {kpi.label}
              </p>
              <p className="mt-3 text-2xl font-semibold text-white">{kpi.value}</p>
              <p className="mt-2 text-xs text-[#666666]">{kpi.note}</p>
            </div>
          );
        })}
      </div>

      <div className="mt-10 rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <div className="border-b border-white/10 px-6 py-4">
          <h2 className="text-lg font-semibold tracking-tight text-white">TEAM PAYOUT ROSTER</h2>
          <p className="mt-1 text-xs text-[#888888]">
            {filtered.length} of {approved.length} member{approved.length === 1 ? '' : 's'} shown
            {counts.pending > 0 ? ' · ' + counts.pending + ' pending approval' : ''} ·{' '}
            {dateRange ? 'Range: ' + fmtRangeLabel(dateRange) : 'Range: All Time'}
          </p>
        </div>

        {filtered.length === 0 ? (
          <div className="flex min-h-[180px] items-center justify-center">
            <p className="text-sm text-[#666666]">
              {approved.length === 0
                ? 'No approved team members yet — approvals happen on the Team Management page'
                : 'No team members match the selected role filter'}
            </p>
          </div>
        ) : (
          <div className="space-y-6 p-6">
            {filtered.map((member) => (
              <MemberBlock
                key={member.id}
                member={member}
                cards={cardsByMember[member.id] ?? []}
                onIssue={(record) => setIssueTarget({ member: member.record, record })}
                onOpenProof={(attachment, title) => setProofView({ attachment, title })}
                onCreatePeriod={() => setPeriodPicker({ member: member.record, existing: null })}
                onEditPeriod={(record) => setPeriodPicker({ member: member.record, existing: record })}
                onAdjust={(record) => setAdjustTarget({ member: member.record, record })}
              />
            ))}
          </div>
        )}
      </div>

      {periodPicker && (
        <PeriodDatePicker
          title="Select Payout Period"
          initialFrom={periodPicker.existing?.periodFrom ? isoToDdMmYyyy(periodPicker.existing.periodFrom) : ''}
          initialTo={periodPicker.existing?.periodTo ? isoToDdMmYyyy(periodPicker.existing.periodTo) : ''}
          onClose={() => setPeriodPicker(null)}
          onSave={(fromIso, toIso) => {
            if (periodPicker.existing) {
              changeTeamPayoutPeriod(periodPicker.member, periodPicker.existing.periodId, fromIso, toIso);
            } else if (periodPicker.member.pay?.type === 'fixed') {
              /* Fixed members start their current calendar-month cycle. */
              markTeamPayoutProcessing(
                periodPicker.member,
                fixedPeriodId(cycleKeyOf()),
                'fixed',
                fixedCycleRange(cycleKeyOf()).from,
                fixedCycleRange(cycleKeyOf()).to
              );
            } else {
              startRangePeriod(periodPicker.member, fromIso, toIso);
            }
            setPeriodPicker(null);
          }}
        />
      )}

      {adjustTarget && (
        <AdjustHoursGrossModal
          initialHours={adjustTarget.record.manualHours}
          initialGross={adjustTarget.record.manualGross}
          onClose={() => setAdjustTarget(null)}
          onSave={(hours, gross) => {
            if (hours === null && gross === null) {
              clearTeamPayoutOverride(adjustTarget.member, adjustTarget.record.periodId);
            } else {
              adjustTeamPayoutHoursGross(adjustTarget.member, adjustTarget.record.periodId, hours, gross);
            }
            setAdjustTarget(null);
          }}
        />
      )}

      {issueTarget && (
        <IssuePaymentModal
          open
          creatorName={issueTarget.member.fullName}
          platform="Team Payout"
          amount={issueTarget.record.status === 'issued' ? issueTarget.record.lockedAmount ?? issueTarget.record.amount : issueTarget.record.amount}
          methodConfig={loadPayoutMethodConfig(issueTarget.member.id)}
          onClose={() => setIssueTarget(null)}
          onConfirm={async (proof) =>
            issueTeamPayout(
              issueTarget.member,
              issueTarget.record.periodId,
              issueTarget.record.method,
              proof.ref,
              proof.note,
              proof.paymentScreenshot,
              proof.transactionScreenshot
            )
          }
        />
      )}

      {proofView && (
        <ProofLightbox attachment={proofView.attachment} title={proofView.title} onClose={() => setProofView(null)} />
      )}
    </div>
  );
}
