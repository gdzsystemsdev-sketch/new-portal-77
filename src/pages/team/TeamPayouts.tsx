import { useEffect, useMemo, useState } from 'react';
import { BadgeDollarSign, CalendarClock, Check, Eye, HandCoins, Landmark, Loader as Loader2, Wallet, X } from 'lucide-react';
import TeamGate from '@/pages/team/TeamGate';
import { subscribe } from '@/lib/snapshotStore';
import { loadActiveTeamMember } from '@/lib/teamViewing';
import {
  TEAM_PAYOUT_STEPS,
  TEAM_STAGE_PILL,
  fmtUsd,
  loadTeamPayoutView,
  requestTeamPayout,
  type TeamPayoutRecord,
  type TeamPayoutStage,
  type TeamPayoutView,
} from '@/lib/teamPayouts';

function StageTracker({ stage }: { stage: TeamPayoutStage }) {
  const activeIndex = TEAM_PAYOUT_STEPS.findIndex((step) => step.key === stage);
  return (
    <div className="grid gap-3 sm:grid-cols-5">
      {TEAM_PAYOUT_STEPS.map((step, index) => {
        const done = index < activeIndex;
        const active = index === activeIndex;
        return (
          <div
            key={step.key}
            className={
              'rounded-2xl border p-4 transition-colors ' +
              (active
                ? TEAM_STAGE_PILL[stage]
                : done
                  ? 'border-emerald-400/30 bg-emerald-400/10'
                  : 'border-white/10 bg-[#0A0A0A]')
            }
          >
            <div className="flex items-center justify-between">
              <span
                className={
                  'flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold ' +
                  (active
                    ? 'bg-[#FF1493]/20 text-[#FF1493]'
                    : done
                      ? 'bg-emerald-400/20 text-emerald-300'
                      : 'bg-white/5 text-[#555555]')
                }
              >
                {done ? <Check size={13} /> : index + 1}
              </span>
              {active && <Loader2 size={14} className="animate-spin opacity-60" />}
            </div>
            <p
              className={
                'mt-2.5 text-xs font-semibold ' +
                (active ? 'text-white' : done ? 'text-emerald-300' : 'text-[#666666]')
              }
            >
              {step.label}
            </p>
          </div>
        );
      })}
    </div>
  );
}

function ProofModal({ record, onClose }: { record: TeamPayoutRecord; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button aria-label="Close proof" onClick={onClose} className="absolute inset-0 h-full w-full cursor-default bg-black/80 backdrop-blur-sm" />
      <div className="relative w-full max-w-lg rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-white">Payment Proof — {record.method}</h3>
          <button
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-[#111111] text-[#888888] hover:text-white"
          >
            <X size={15} />
          </button>
        </div>
        <div className="mt-4 overflow-hidden rounded-xl border border-white/10 bg-[#111111]">
          {record.proof ? (
            <img src={record.proof.dataUrl} alt={'Payment proof ' + record.proof.fileName} className="max-h-[60vh] w-full object-contain" />
          ) : (
            <p className="px-4 py-10 text-center text-xs text-[#666666]">
              No proof screenshot attached to this payout yet. It appears here once the Admin uploads it.
            </p>
          )}
        </div>
        <p className="mt-3 text-[11px] text-[#666666]">
          Issued {record.issuedAt || '—'} · {fmtUsd(record.lockedAmount ?? record.amount)} · {record.method}
        </p>
      </div>
    </div>
  );
}

/* Itemized period breakdown card shown under the tracker when a payout
   period is in flight. */
function PeriodBreakdownCard({ view }: { view: TeamPayoutView }) {
  const record = view.activePeriod;
  const breakdown = view.activeBreakdown;
  if (!record) return null;
  const isIssued = record.status === 'issued';
  const amount = isIssued ? record.lockedAmount ?? record.amount : record.amount ?? breakdown?.total ?? 0;
  const label = record.periodFrom
    ? record.periodFrom.slice(0, 10).split('-').reverse().join('/') +
      ' – ' +
      record.periodTo.slice(0, 10).split('-').reverse().join('/')
    : 'Select Dates';
  return (
    <div className="mt-6 rounded-2xl border border-white/10 bg-[#111111] p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-white">{label}</p>
          {breakdown && !isIssued && (
            <p className="mt-1 text-[11px] text-[#666666]">{breakdown.basis}</p>
          )}
          {isIssued && record.snapshotHours !== null && record.snapshotRate !== null && record.snapshotRate > 0 && (
            <p className="mt-1 text-[11px] text-[#666666]">
              {Math.round(record.snapshotHours * 10) / 10}h @ {fmtUsd(record.snapshotRate)}/h
              {record.snapshotGross !== null && record.snapshotGross > 0 ? ' · ' + fmtUsd(record.snapshotGross) + ' gross' : ''}
            </p>
          )}
        </div>
        <p className="text-lg font-bold text-[#FF1493]">{fmtUsd(amount)}</p>
      </div>
      {breakdown && !isIssued && (breakdown.basePay > 0 || breakdown.commissionPay > 0) && (
        <div className="mt-3 space-y-1.5 border-t border-white/5 pt-3 text-xs">
          {breakdown.basePay > 0 && (
            <p className="flex justify-between">
              <span className="text-[#888888]">Base Pay (hours × rate)</span>
              <span className="text-white">{fmtUsd(breakdown.basePay)}</span>
            </p>
          )}
          {breakdown.commissionPay > 0 && (
            <p className="flex justify-between">
              <span className="text-[#888888]">Commission Pay (gross × split)</span>
              <span className="text-white">{fmtUsd(breakdown.commissionPay)}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function TeamPayoutsInner() {
  const [member, setMember] = useState(() => loadActiveTeamMember());
  const [requesting, setRequesting] = useState(false);
  const [requested, setRequested] = useState(false);
  const [proofRecord, setProofRecord] = useState<TeamPayoutRecord | null>(null);

  useEffect(() => {
    return subscribe(() => setMember(loadActiveTeamMember()));
  }, []);

  const view: TeamPayoutView | null = useMemo(() => loadTeamPayoutView(member), [member]);

  if (!member || !view) return null;

  const handleRequest = () => {
    if (!view.canRequest) return;
    setRequesting(true);
    const ok = requestTeamPayout(member, view.activePeriod?.periodId ?? null);
    setRequesting(false);
    setRequested(ok);
  };

  return (
    <div>
      <div className="mb-8">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]">
            <HandCoins size={20} />
          </span>
          <h1 className="text-3xl font-semibold tracking-tight text-white">My Earnings &amp; Payouts</h1>
        </div>
        <p className="mt-2 text-sm text-[#888888]">
          Your own earnings, pay structure and payout history
          {view.sandbox ? ' — sandbox preview figures, nothing here affects real records' : ''}.
        </p>
      </div>

      {/* Pay structure badge + KPI row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#FF1493]/30 bg-[#FF1493]/[0.06] p-6">
          <p className="flex items-center gap-1.5 text-[11px] tracking-wide text-[#888888]">
            <BadgeDollarSign size={12} /> PAY STRUCTURE
          </p>
          <p className="mt-3 text-lg font-bold text-[#FF1493]">{view.payBadge}</p>
          <p className="mt-2 text-xs text-[#666666]">Set by Admin at approval</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
          <p className="flex items-center gap-1.5 text-[11px] tracking-wide text-[#888888]">
            <CalendarClock size={12} /> CURRENT PAYOUT PERIOD
          </p>
          <p className="mt-3 text-3xl font-semibold text-white">
            {fmtUsd(
              view.activePeriod
                ? view.activePeriod.status === 'issued'
                  ? view.activePeriod.lockedAmount ?? view.activePeriod.amount
                  : view.activeBreakdown?.total ?? view.activePeriod.amount
                : 0
            )}
          </p>
          <p className="mt-2 text-xs text-[#666666]">{view.activeBreakdown?.basis ?? view.cycleLabel}</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
          <p className="flex items-center gap-1.5 text-[11px] tracking-wide text-[#888888]">
            <Wallet size={12} /> READY FOR REQUEST
          </p>
          <p className={'mt-3 text-3xl font-semibold ' + (view.canRequest ? 'text-[#FF1493]' : 'text-white')}>
            {fmtUsd(view.canRequest ? view.activeBreakdown?.total ?? 0 : 0)}
          </p>
          <p className="mt-2 text-xs text-[#666666]">
            {view.canRequest
              ? 'You can request this now'
              : view.stage === 'requested'
                ? 'Requested — awaiting Admin'
                : view.stage === 'issued'
                  ? 'Latest payout has been issued'
                  : 'Locked until Admin marks funds ready'}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
          <p className="flex items-center gap-1.5 text-[11px] tracking-wide text-[#888888]">
            <Landmark size={12} /> LIFETIME PAID OUT
          </p>
          <p className="mt-3 text-3xl font-semibold text-white">{fmtUsd(view.lifetimePaid)}</p>
          <p className="mt-2 text-xs text-[#666666]">{view.history.length} completed payout{view.history.length === 1 ? '' : 's'}</p>
        </div>
      </div>

      {/* 5-step tracker + request action */}
      <div className="mt-10 rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-white">PAYOUT STATUS</h2>
            <p className="mt-1 text-xs text-[#888888]">Live from the same payout ledger the Admin portal uses</p>
          </div>
          <span className={'rounded-full border px-3 py-1 text-xs font-semibold ' + TEAM_STAGE_PILL[view.stage]}>
            {TEAM_PAYOUT_STEPS.find((step) => step.key === view.stage)?.label}
          </span>
        </div>
        <div className="mt-5">
          <StageTracker stage={view.stage} />
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-3">
          {view.stage === 'requested' ? (
            <p className="rounded-xl border border-[#FF1493]/30 bg-[#FF1493]/10 px-4 py-3 text-xs font-semibold text-[#FF1493]">
              Payout requested on {view.requestedAt} — the Admin issues payment from their portal.
            </p>
          ) : view.stage === 'issued' ? (
            <p className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-4 py-3 text-xs font-semibold text-emerald-300">
              Payment issued — {fmtUsd(view.activePeriod?.lockedAmount ?? view.activePeriod?.amount ?? 0)} with receipt
              in your history below.
            </p>
          ) : (
            <button
              onClick={handleRequest}
              disabled={!view.canRequest || requesting}
              className="flex min-h-[48px] items-center gap-2 rounded-xl bg-[#FF1493] px-5 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {requesting ? <Loader2 size={14} className="animate-spin" /> : <HandCoins size={14} />}
              {view.canRequest ? 'Request Payout (' + fmtUsd(view.activeBreakdown?.total ?? 0) + ')' : 'Not Ready for Request'}
            </button>
          )}
          {requested && (
            <span className="text-xs font-semibold text-emerald-300">Request saved.</span>
          )}
        </div>
        <PeriodBreakdownCard view={view} />
        {view.sandbox && view.stage === 'ready' && (
          <p className="mt-3 text-[11px] text-[#666666]">
            Sandbox preview — the Request button shows the flow but never writes a real record.
          </p>
        )}
      </div>

      {/* History + proofs */}
      <div className="mt-10 rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <div className="border-b border-white/10 px-6 py-4">
          <h2 className="text-lg font-semibold tracking-tight text-white">PAYOUT HISTORY</h2>
          <p className="mt-1 text-xs text-[#888888]">Completed payouts with Admin-uploaded proof receipts — dates dd/mm/yyyy</p>
        </div>
        {view.history.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-white">No payouts issued yet</p>
            <p className="mx-auto mt-2 max-w-sm text-xs leading-relaxed text-[#666666]">
              Once the Admin issues a payment to you, it appears here with its date, amount, method and proof receipt.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-[#111111] text-left text-[#888888]">
                  <th className="px-4 py-3 font-medium">Period</th>
                  <th className="px-4 py-3 text-right font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Method</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 text-right font-medium">Proof</th>
                </tr>
              </thead>
              <tbody>
                {view.history.map((record) => (
                  <tr key={record.id} className="border-b border-white/5 last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-medium text-white">
                        {record.periodFrom && record.periodTo
                          ? record.periodFrom.split('-').reverse().join('/') +
                            ' – ' +
                            record.periodTo.split('-').reverse().join('/')
                          : record.periodId}
                      </p>
                      {record.issuedAt && <p className="mt-0.5 text-[10px] text-[#666666]">Issued {record.issuedAt}</p>}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-[#FF1493]">{fmtUsd(record.lockedAmount ?? record.amount)}</td>
                    <td className="px-4 py-3 text-[#BBBBBB]">{record.method}</td>
                    <td className="px-4 py-3">
                      <span className={'rounded-full border px-2.5 py-1 text-[10px] font-semibold ' + TEAM_STAGE_PILL[record.status]}>
                        Paid
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => setProofRecord(record)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/10 bg-[#111111] px-3 text-[11px] font-semibold text-white transition-colors hover:border-[#FF1493]/50 hover:text-[#FF1493]"
                      >
                        <Eye size={12} /> View Proof
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {proofRecord && <ProofModal record={proofRecord} onClose={() => setProofRecord(null)} />}
    </div>
  );
}

export default function TeamPayouts() {
  return <TeamGate path="/team/payouts">{<TeamPayoutsInner />}</TeamGate>;
}
