/* Role tab bodies (part 1): Account Manager, Stream Chatter,
   Off-Platform Chatter. Each tab is read-mostly and scoped to one assigned
   model's bundle. Zero Supabase, zero network. */

import { useState } from 'react';
import { Calendar, CalendarClock, CircleCheck as CheckCircle2, ChevronDown, Circle, Clock, GraduationCap, Image as ImageIcon, MessageSquare, Phone, Send, ShieldAlert, StickyNote, TrendingUp, Upload, UserCheck, Wallet } from 'lucide-react';
import {
  earningsBreakdown,
  fmtDdMmYyyy,
  fmtStamp,
  fmtTime12,
  fmtUsd,
  loadModelEscalations,
  loadHandoffNotes,
  pushModelEscalation,
  saveHandoffNoteForModel,
  vipRequests,
  type DetailBundle,
  type EscalationRecord,
  type HandoffNote,
} from '@/lib/teamModels';
import type { TeamOnboardingRecord } from '@/lib/teamOnboarding';
import {
  DetailInput,
  DetailTextarea,
  EmptyBlock,
  InfoRow,
  Pill,
  PrimaryAction,
  Progress,
  SectionCard,
  SecondaryAction,
} from '@/pages/team/teamModelsUi';

/* ---------- Account Manager ---------- */

export function AccountManagerTab({ bundle }: { bundle: DetailBundle; member?: TeamOnboardingRecord }) {
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [flaggedIds, setFlaggedIds] = useState<Record<string, boolean>>({});
  const earnings = earningsBreakdown(bundle);
  const pending = bundle.bioRequests.filter((request) => request.status === 'pending');
  const totalGross = earnings.reduce((sum, row) => sum + row.gross, 0);
  const totalNet = earnings.reduce((sum, row) => sum + row.net, 0);

  const flagRequest = (id: string) => {
    const wasFlagged = flaggedIds[id] === true;
    setFlaggedIds((prev) => ({ ...prev, [id]: !wasFlagged }));
  };

  const commentRequest = (id: string) => {
    const draft = (commentDrafts[id] ?? '').trim();
    if (!draft) return;
    setCommentDrafts((prev) => ({ ...prev, [id]: '' }));
  };

  return (
    <div className="space-y-5">
      <SectionCard title="Onboarding Progress" icon={<GraduationCap size={15} />}>
        {bundle.onboarding?.submitted ? (
          <div className="flex items-center gap-2 text-xs text-emerald-300">
            <CheckCircle2 size={14} /> Onboarding submitted — all steps complete.
          </div>
        ) : (
          <EmptyBlock icon={<GraduationCap size={16} />} message="Onboarding not submitted yet. The model completes this from their own portal." />
        )}
        <div className="mt-4 space-y-2">
          <InfoRow label="Setup Path" value={bundle.onboarding?.setup_path === 'new_accounts' ? 'Brand New Accounts' : bundle.onboarding?.setup_path === 'existing_accounts' ? 'Already Has Accounts' : bundle.onboarding?.setup_path === 'hybrid' ? 'Hybrid' : 'Not chosen'} />
          <InfoRow label="Country" value={bundle.onboarding?.country || bundle.profile.country} />
        </div>
      </SectionCard>

      <SectionCard
        title="Weekly Hours vs 20-Hour Minimum"
        subtitle="Derived from booked streaming shifts"
        icon={<Clock size={15} />}
      >
        <div className="space-y-3">
          {bundle.hours.recentWeeks.map((week) => (
            <div key={week.label}>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="text-[#888888]">{week.label}</span>
                <span className={week.belowMinimum ? 'font-semibold text-amber-300' : 'font-semibold text-emerald-300'}>
                  {week.hours}h / 20h
                </span>
              </div>
              <Progress value={(week.hours / 20) * 100} tone={week.belowMinimum ? 'danger' : 'success'} />
            </div>
          ))}
        </div>
        <div className="mt-4 flex items-center gap-2">
          <Pill tone={bundle.hours.strikes > 0 ? 'warning' : 'success'}>
            {bundle.hours.strikes > 0
              ? bundle.hours.strikes + ' strike' + (bundle.hours.strikes > 1 ? 's' : '') + ' (weeks under minimum)'
              : 'No strikes — meeting the minimum'}
          </Pill>
        </div>
      </SectionCard>

      <SectionCard
        title="Earnings Breakdown (Read-Only)"
        subtitle="From the agency ledger — Account Managers cannot issue payouts"
        icon={<Wallet size={15} />}
      >
        {earnings.length === 0 ? (
          <EmptyBlock icon={<Wallet size={16} />} message="No recorded earnings yet for this model." />
        ) : (
          <>
            <div className="overflow-hidden rounded-xl border border-white/10">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-white/10 bg-[#111111] text-left text-[#888888]">
                    <th className="px-3 py-2 font-medium">Platform</th>
                    <th className="px-3 py-2 text-right font-medium">Gross</th>
                    <th className="px-3 py-2 text-right font-medium">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {earnings.map((row) => (
                    <tr key={row.platform} className="border-b border-white/5 last:border-0">
                      <td className="px-3 py-2 font-medium text-white">{row.platform}</td>
                      <td className="px-3 py-2 text-right text-[#BBBBBB]">{fmtUsd(row.gross)}</td>
                      <td className="px-3 py-2 text-right text-[#FF1493]">{fmtUsd(row.net)}</td>
                    </tr>
                  ))}
                  <tr className="bg-[#111111]">
                    <td className="px-3 py-2 font-bold text-white">Total</td>
                    <td className="px-3 py-2 text-right font-bold text-white">{fmtUsd(totalGross)}</td>
                    <td className="px-3 py-2 text-right font-bold text-[#FF1493]">{fmtUsd(totalNet)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-[11px] text-[#666666]">
              <ShieldAlert size={12} /> Payout execution stays with the Admin portal.
            </p>
          </>
        )}
      </SectionCard>

      <SectionCard
        title="Pending Profile & Bio Change Requests"
        subtitle="Flag or comment — final approval stays with Admin"
        icon={<MessageSquare size={15} />}
      >
        {bundle.bioRequests.length === 0 ? (
          <EmptyBlock icon={<MessageSquare size={16} />} message="No change requests from this model yet." />
        ) : (
          <div className="space-y-3">
            {bundle.bioRequests.map((request) => {
              const isFlagged = flaggedIds[request.id] === true;
              return (
                <div key={request.id} className="rounded-xl border border-white/10 bg-[#111111] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Pill tone={request.status === 'pending' ? 'accent' : request.status === 'approved' ? 'success' : 'danger'}>
                        {request.status}
                      </Pill>
                      <span className="text-[11px] text-[#888888]">Submitted {request.submittedAt}</span>
                    </div>
                    {request.status === 'pending' && (
                      <button
                        onClick={() => flagRequest(request.id)}
                        className={
                          'flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 text-[11px] font-semibold transition-colors ' +
                          (isFlagged
                            ? 'border-amber-400/40 bg-amber-400/10 text-amber-300'
                            : 'border-white/10 bg-black/40 text-[#888888] hover:border-amber-400/40 hover:text-amber-300')
                        }
                      >
                        <ShieldAlert size={12} /> {isFlagged ? 'Flagged for Admin' : 'Flag for Admin'}
                      </button>
                    )}
                  </div>
                  {(request.suggestedStageName || request.suggestedBio || request.reason) && (
                    <div className="mt-3 space-y-1.5 text-[11px] leading-relaxed text-[#BBBBBB]">
                      {request.suggestedStageName && <p><span className="text-[#888888]">Suggested stage name:</span> {request.suggestedStageName}</p>}
                      {request.suggestedBio && <p><span className="text-[#888888]">Suggested bio:</span> {request.suggestedBio}</p>}
                      {request.reason && <p><span className="text-[#888888]">Reason:</span> {request.reason}</p>}
                    </div>
                  )}
                  {request.status === 'pending' && (
                    <div className="mt-3 space-y-2">
                      <DetailTextarea
                        rows={2}
                        placeholder="Add a comment for the Admin reviewing this request…"
                        value={commentDrafts[request.id] ?? ''}
                        onChange={(event) => setCommentDrafts((prev) => ({ ...prev, [request.id]: event.target.value }))}
                      />
                      <PrimaryAction onClick={() => commentRequest(request.id)}>
                        <Send size={13} /> Send Comment to Admin
                      </PrimaryAction>
                    </div>
                  )}
                  {request.adminNote && (
                    <p className="mt-2 text-[11px] text-[#666666]">Admin note: {request.adminNote}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

/* ---------- Stream Chatter ---------- */

export function StreamChatterTab({ bundle, member, modelId, modelName }: { bundle: DetailBundle; member: TeamOnboardingRecord; modelId: string; modelName: string }) {
  const [noteDraft, setNoteDraft] = useState('');
  const [escalationDraft, setEscalationDraft] = useState('');
  const [notes, setNotes] = useState<HandoffNote[]>(() => loadHandoffNotes(modelId));
  const [escalations, setEscalations] = useState<EscalationRecord[]>(() => loadModelEscalations(modelId));

  const addNote = () => {
    const body = noteDraft.trim();
    if (!body) return;
    saveHandoffNoteForModel(modelId, body, member.fullName);
    setNotes(loadHandoffNotes(modelId));
    setNoteDraft('');
  };

  const escalate = (channel: 'WhatsApp' | 'Telegram') => {
    const body = escalationDraft.trim() || 'Shift handoff escalation for ' + modelName;
    pushModelEscalation(member, modelId, body, channel);
    setEscalations(loadModelEscalations(modelId));
    setEscalationDraft('');
  };

  return (
    <div className="space-y-5">
      <SectionCard title="Streaming Content Vault (Read-Only)" icon={<ImageIcon size={15} />}>
        {bundle.streamVault.length === 0 ? (
          <EmptyBlock icon={<Upload size={16} />} message="No streaming vault uploads yet." />
        ) : (
          <div className="space-y-2">
            {bundle.streamVault.slice(0, 12).map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-white">{item.name}</p>
                  <p className="mt-0.5 text-[10px] text-[#888888]">{item.platform} · {item.folder}</p>
                </div>
                <Pill>{item.kind}</Pill>
              </div>
            ))}
            {bundle.streamVault.length > 12 && (
              <p className="text-[11px] text-[#666666]">+ {bundle.streamVault.length - 12} more items</p>
            )}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Shift Handoff Notes" subtitle="Live notes between chatter shifts" icon={<StickyNote size={15} />}>
        <div className="space-y-2">
          <DetailTextarea
            rows={3}
            placeholder="Regulars, goals hit, technical issues, notes for the next shift…"
            value={noteDraft}
            onChange={(event) => setNoteDraft(event.target.value)}
          />
          <PrimaryAction onClick={addNote}>
            <Send size={13} /> Save Handoff Note
          </PrimaryAction>
        </div>
      </SectionCard>

      <SectionCard title="Upcoming & Recent Shifts" icon={<CalendarClock size={15} />}>
        {bundle.shifts.length === 0 ? (
          <EmptyBlock icon={<Calendar size={16} />} message="No shifts booked for this model." />
        ) : (
          <div className="space-y-2">
            {bundle.shifts.slice(0, 6).map((shift, index) => (
              <div key={shift.date + shift.start + index} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-medium text-white">{fmtDdMmYyyy(shift.date)}</p>
                  <p className="mt-0.5 text-[10px] text-[#888888]">{fmtTime12(shift.start)} – {fmtTime12(shift.end)}</p>
                </div>
                <Pill tone={shift.status === 'Live Now' ? 'success' : shift.status === 'Scheduled' ? 'accent' : 'neutral'}>
                  {shift.status || 'Shift'}
                </Pill>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Quick Escalate" subtitle="Ping the agency escalation channel" icon={<ShieldAlert size={15} />}>
        <div className="space-y-2">
          <DetailInput
            placeholder="What needs escalating? (optional — a default message is sent)"
            value={escalationDraft}
            onChange={(event) => setEscalationDraft(event.target.value)}
          />
          <div className="grid grid-cols-2 gap-2">
            <PrimaryAction onClick={() => escalate('WhatsApp')}>
              <Send size={13} /> WhatsApp Admin
            </PrimaryAction>
            <SecondaryAction onClick={() => escalate('Telegram')} icon={<Send size={13} />}>Telegram</SecondaryAction>
          </div>
          {escalations.length > 0 && (
            <p className="text-[11px] text-[#666666]">Last escalation sent {fmtStamp(escalations[0].createdAt)}</p>
          )}
          {notes.length > 0 && (
            <div className="space-y-2 pt-2">
              {notes.slice(0, 5).map((note) => (
                <div key={note.id} className="rounded-xl border border-white/10 bg-black/40 px-3.5 py-2.5">
                  <p className="text-[11px] leading-relaxed text-[#BBBBBB]">{note.body}</p>
                  <p className="mt-1 text-[10px] text-[#666666]">{note.author} · {fmtStamp(note.createdAt)}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </SectionCard>
    </div>
  );
}

/* ---------- Off-Platform Chatter ---------- */

export function OffPlatformChatterTab({ bundle }: { bundle: DetailBundle }) {
  return (
    <div className="space-y-5">
      <SectionCard title="Off-Platform & Subscription Hubs" subtitle="OnlyFans / Fansly activity" icon={<TrendingUp size={15} />}>
        {bundle.metrics.filter((metric) => metric.category !== 'Streaming').length === 0 ? (
          <EmptyBlock icon={<TrendingUp size={16} />} message="No off-platform or subscription metrics recorded." />
        ) : (
          <div className="space-y-2">
            {bundle.metrics
              .filter((metric) => metric.category !== 'Streaming')
              .map((metric) => (
                <div key={metric.platform} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5">
                  <div>
                    <p className="text-xs font-medium text-white">{metric.platform}</p>
                    <p className="mt-0.5 text-[10px] text-[#888888]">{metric.category}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-semibold text-[#FF1493]">{fmtUsd(Number(metric.gross) || 0)}</p>
                    <Pill tone={metric.status === 'Active' ? 'success' : metric.status === 'Paused' ? 'danger' : 'neutral'}>{metric.status}</Pill>
                  </div>
                </div>
              ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Off-Platform Content Vault (Read-Only)" icon={<ImageIcon size={15} />}>
        {bundle.offVault.length === 0 ? (
          <EmptyBlock icon={<Upload size={16} />} message="No off-platform uploads yet." />
        ) : (
          <div className="space-y-2">
            {bundle.offVault.slice(0, 12).map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-white">{item.name}</p>
                  <p className="mt-0.5 text-[10px] text-[#888888]">{item.platform} · {item.folder}{item.fanName ? ' · ' + item.fanName : ''}</p>
                </div>
                <Pill>{item.kind}</Pill>
              </div>
            ))}
            {bundle.offVault.length > 12 && (
              <p className="text-[11px] text-[#666666]">+ {bundle.offVault.length - 12} more items</p>
            )}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Chatting Scripts & Notes" subtitle="Shared chatter notes from the model portal" icon={<MessageSquare size={15} />}>
        {bundle.offNotes.length === 0 ? (
          <EmptyBlock icon={<StickyNote size={16} />} message="No chatting scripts or notes saved." />
        ) : (
          <div className="space-y-2">
            {bundle.offNotes.map((note) => (
              <div key={note.id} className="rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5">
                <p className="text-xs font-semibold text-white">{note.title}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#BBBBBB]">{note.body}</p>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="VIP / Custom Request Notes" subtitle="Open custom fan orders" icon={<UserCheck size={15} />}>
        {vipRequests(bundle).length === 0 ? (
          <EmptyBlock icon={<UserCheck size={16} />} message="No VIP or custom requests yet." />
        ) : (
          <div className="space-y-2">
            {vipRequests(bundle).slice(0, 8).map((request) => (
              <div key={request.id} className="rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-white">{request.fanName}</p>
                  <div className="flex items-center gap-1.5">
                    <Pill tone={request.tier === 'Whale' ? 'accent' : 'neutral'}>{request.tier}</Pill>
                    <Pill tone={request.completed ? 'success' : 'warning'}>{request.completed ? 'Completed' : 'Open'}</Pill>
                  </div>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[#BBBBBB]">{request.request}</p>
                <p className="mt-1.5 flex items-center gap-2 text-[10px] text-[#888888]">
                  <Phone size={10} /> {request.platform}
                  {request.dueDate && <> · Due {request.dueDate}</>}
                  {request.price > 0 && <> · {fmtUsd(request.price)}</>}
                </p>
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}
