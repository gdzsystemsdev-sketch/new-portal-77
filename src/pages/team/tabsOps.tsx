/* Role tab bodies (part 2): Personal Coach, Profile Operator, Tech Support.
   Same bundle-driven, read-mostly pattern as tabsChatter.tsx. */

import { useState } from 'react';
import { CircleCheck as CheckCircle2, ChevronDown, Circle, Globe, GraduationCap, HardDrive, Headphones, Image as ImageIcon, ListChecks, Monitor, Pencil, Plus, Sparkles, Target, Wrench } from 'lucide-react';
import { readTable } from '@/lib/snapshotStore';
import { safeObj, safeTrim } from '@/lib/strings';
import {
  fmtDdMmYyyy,
  fmtStamp,
  loadCoachingEntries,
  saveCoachingEntries,
  type CoachingEntry,
  type DetailBundle,
} from '@/lib/teamModels';
import {
  checklistSteps,
  fmtFileSize,
  stepStatus,
} from '@/lib/modelOnboarding';
import {
  DetailInput,
  DetailTextarea,
  EmptyBlock,
  InfoRow,
  Pill,
  PrimaryAction,
  Progress,
  SectionCard,
} from '@/pages/team/teamModelsUi';

/* Competitions this model joined (from the shared competitions tables). */
interface CompetitionStanding {
  id: string;
  title: string;
  status: string;
}

function joinedCompetitionsFor(modelId: string): CompetitionStanding[] {
  const joined = new Set(
    readTable<Record<string, unknown>>('competition_progress')
      .map((row) => safeObj(row))
      .filter((row) => safeTrim(row.creator_id) === modelId)
      .map((row) => safeTrim(row.competition_id))
  );
  return readTable<Record<string, unknown>>('competitions')
    .map((row) => safeObj(row))
    .filter((row) => joined.has(safeTrim(row.id)))
    .map((row) => ({
      id: safeTrim(row.id),
      title: safeTrim(row.title) || safeTrim(row.id),
      status: safeTrim(row.status),
    }));
}

/* ---------- Personal Coach ---------- */

export function PersonalCoachTab({ bundle, memberId, modelId }: { bundle: DetailBundle; memberId: string; modelId: string }) {
  const [entries, setEntries] = useState<CoachingEntry[]>(() => loadCoachingEntries(memberId, modelId));
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const week = bundle.hours.recentWeeks[0];
  const weekHours = week?.hours ?? 0;
  const lastWeek = bundle.hours.recentWeeks[1];
  const joinedCompetitions = joinedCompetitionsFor(bundle.modelId);

  const addEntry = () => {
    if (!title.trim()) return;
    const entry: CoachingEntry = {
      id: 'coach-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
      title: title.trim(),
      body: body.trim(),
      done: false,
      createdAt: new Date().toISOString(),
    };
    const next = [entry, ...entries];
    saveCoachingEntries(memberId, modelId, next);
    setEntries(next);
    setTitle('');
    setBody('');
  };

  const toggleEntry = (id: string) => {
    const next = entries.map((entry) => (entry.id === id ? { ...entry, done: !entry.done } : entry));
    saveCoachingEntries(memberId, modelId, next);
    setEntries(next);
  };

  return (
    <div className="space-y-5">
      <SectionCard title="Weekly Hours & Goal Progress" icon={<Target size={15} />}>
        <div className="space-y-3">
          <div>
            <div className="mb-1 flex items-center justify-between text-xs">
              <span className="text-[#888888]">This week</span>
              <span className={(weekHours >= 20 ? 'text-emerald-300' : 'text-amber-300') + ' font-semibold'}>
                {weekHours}h / 20h
              </span>
            </div>
            <Progress value={(weekHours / 20) * 100} tone={weekHours >= 20 ? 'success' : 'danger'} />
          </div>
          {lastWeek && (
            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="text-[#888888]">Last week</span>
                <span className={(lastWeek.hours >= 20 ? 'text-emerald-300' : 'text-amber-300') + ' font-semibold'}>
                  {lastWeek.hours}h / 20h
                </span>
              </div>
              <Progress value={(lastWeek.hours / 20) * 100} tone={lastWeek.hours >= 20 ? 'success' : 'danger'} />
            </div>
          )}
        </div>
      </SectionCard>

      <SectionCard title="Incentive Standings" subtitle="Competitions this model joined" icon={<Sparkles size={15} />}>
        {joinedCompetitions.length === 0 ? (
          <EmptyBlock icon={<Sparkles size={16} />} message="Not enrolled in any incentive competitions yet." />
        ) : (
          <div className="space-y-2">
            {joinedCompetitions.map((competition) => (
              <div key={competition.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5">
                <p className="text-xs font-medium text-white">{competition.title}</p>
                <Pill tone={competition.status === 'Active' ? 'accent' : 'neutral'}>{competition.status || 'Joined'}</Pill>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Private Coaching Notes & Action Items" subtitle="Only visible to you (per member + model)" icon={<Pencil size={15} />}>
        <div className="space-y-2">
          <DetailInput placeholder="Action item title (e.g. tighten intro pitch)" value={title} onChange={(event) => setTitle(event.target.value)} />
          <DetailTextarea rows={2} placeholder="Details, coaching focus, follow-up date…" value={body} onChange={(event) => setBody(event.target.value)} />
          <PrimaryAction onClick={addEntry}>
            <Plus size={13} /> Add Coaching Note
          </PrimaryAction>
        </div>
        {entries.length > 0 && (
          <div className="mt-4 space-y-2">
            {entries.map((entry) => (
              <button
                key={entry.id}
                onClick={() => toggleEntry(entry.id)}
                className="flex w-full items-start gap-2.5 rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5 text-left transition-colors hover:border-white/25"
              >
                {entry.done ? (
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-400" />
                ) : (
                  <Circle size={15} className="mt-0.5 shrink-0 text-[#555555]" />
                )}
                <div className="min-w-0 flex-1">
                  <p className={'text-xs font-semibold ' + (entry.done ? 'text-[#666666] line-through' : 'text-white')}>{entry.title}</p>
                  {entry.body && <p className="mt-0.5 text-[11px] leading-relaxed text-[#888888]">{entry.body}</p>}
                  <p className="mt-1 text-[10px] text-[#555555]">{fmtStamp(entry.createdAt)}</p>
                </div>
              </button>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

/* ---------- Profile Operator ---------- */

export function ProfileOperatorTab({ bundle }: { bundle: DetailBundle }) {
  const steps = checklistSteps();
  const onboarding = bundle.onboarding;
  const doneCount = steps.filter((step) => stepStatus(step.key, onboarding).done).length;
  const geoList = [
    ...(onboarding?.country ? [onboarding.country] : []),
    ...(bundle.privacy.blockedRegions ?? []),
  ];
  const mediaFolders = [
    { label: 'ID Document (Front)', file: onboarding?.id_document_front ?? null },
    { label: 'ID Document (Back)', file: onboarding?.id_document_back ?? null },
    { label: 'Verification Selfie', file: onboarding?.verification_selfie ?? null },
  ];
  const pendingRequests = bundle.bioRequests.filter((request) => request.status === 'pending');
  const reviewedRequests = bundle.bioRequests.filter((request) => request.status !== 'pending');

  return (
    <div className="space-y-5">
      <SectionCard
        title="Onboarding Pipeline Checklist"
        subtitle={onboarding?.setup_path === 'existing_accounts' ? 'Path B — Already Has Accounts' : onboarding?.setup_path === 'hybrid' ? 'Path C — Hybrid' : 'Path A — Brand New Accounts'}
        icon={<ListChecks size={15} />}
      >
        <div className="mb-3">
          <div className="mb-1 flex items-center justify-between text-xs">
            <span className="text-[#888888]">{doneCount} of {steps.length} steps complete</span>
            <span className="font-semibold text-[#FF1493]">{Math.round((doneCount / steps.length) * 100)}%</span>
          </div>
          <Progress value={(doneCount / steps.length) * 100} />
        </div>
        <div className="space-y-2">
          {steps.map((step) => {
            const status = stepStatus(step.key, onboarding);
            return (
              <div key={step.key} className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5">
                {status.done ? (
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-400" />
                ) : (
                  <Circle size={15} className="mt-0.5 shrink-0 text-[#555555]" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white">{step.number}. {step.title}</p>
                  {status.detail && <p className="mt-0.5 text-[10px] text-[#888888]">{status.detail}</p>}
                </div>
              </div>
            );
          })}
        </div>
      </SectionCard>

      <SectionCard title="Stage Name & Streaming Usernames" icon={<GraduationCap size={15} />}>
        <div className="divide-y divide-white/5">
          <InfoRow label="Stage Name" value={bundle.profile.stageName || onboarding?.stage_name} />
          <InfoRow label="Preferred Handle" value={bundle.profile.preferredHandle || onboarding?.handle} />
          {Object.entries(bundle.profile.platformUsernames).map(([platform, username]) => (
            <InfoRow key={platform} label={platform} value={'@' + username} />
          ))}
          {onboarding && Object.entries(onboarding.streaming_handles ?? {}).map(([platform, username]) => (
            bundle.profile.platformUsernames[platform] ? null : (
              <InfoRow key={'ob-' + platform} label={platform} value={'@' + username} />
            )
          ))}
        </div>
      </SectionCard>

      <SectionCard title="Geo-Blocking Checklist" icon={<Globe size={15} />}>
        {geoList.length === 0 ? (
          <EmptyBlock icon={<Globe size={16} />} message="No country or geo-blocked regions configured." />
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {onboarding?.country && <Pill tone="accent">Country: {onboarding.country}</Pill>}
            {(bundle.privacy.blockedRegions ?? []).map((region) => (
              <Pill key={region}>Blocked: {region}</Pill>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Media Upload Folders" subtitle="Onboarding identity + starter media" icon={<ImageIcon size={15} />}>
        <div className="space-y-2">
          {mediaFolders.map((folder) => (
            <div key={folder.label} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5">
              <p className="text-xs font-medium text-white">{folder.label}</p>
              {folder.file ? (
                <span className="text-[10px] text-[#888888]">{folder.file.name} · {fmtFileSize(folder.file.size)}</span>
              ) : (
                <span className="text-[10px] text-[#555555]">Not uploaded</span>
              )}
            </div>
          ))}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5">
            <p className="text-xs font-medium text-white">Starter Photos</p>
            <span className="text-[10px] text-[#888888]">{(onboarding?.photos ?? []).length} uploaded</span>
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5">
            <p className="text-xs font-medium text-white">Starter Videos</p>
            <span className="text-[10px] text-[#888888]">{(onboarding?.videos ?? []).length} uploaded</span>
          </div>
        </div>
      </SectionCard>

      <SectionCard
        title="Approved Profile & Bio Change Queue"
        subtitle="Requests awaiting execution by the Profile Operator"
        icon={<Pencil size={15} />}
      >
        {pendingRequests.length === 0 && reviewedRequests.length === 0 ? (
          <EmptyBlock icon={<Pencil size={16} />} message="No profile change requests yet." />
        ) : (
          <div className="space-y-2">
            {pendingRequests.map((request) => (
              <div key={request.id} className="rounded-xl border border-[#FF1493]/30 bg-[#FF1493]/[0.06] px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-white">Pending — submitted {request.submittedAt}</p>
                  <Pill tone="accent">Awaiting Admin</Pill>
                </div>
                {request.suggestedStageName && <p className="mt-1 text-[11px] text-[#BBBBBB]">Stage name: {request.suggestedStageName}</p>}
              </div>
            ))}
            {reviewedRequests.map((request) => (
              <div key={request.id} className="rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-white">{request.status === 'approved' ? 'Approved' : 'Rejected'} · {request.reviewedAt}</p>
                  <Pill tone={request.status === 'approved' ? 'success' : 'danger'}>{request.status}</Pill>
                </div>
                {request.adminNote && <p className="mt-1 text-[11px] text-[#666666]">{request.adminNote}</p>}
              </div>
            ))}
          </div>
        )}
      </SectionCard>
    </div>
  );
}

/* ---------- Tech Support ---------- */

export function TechSupportTab({ bundle }: { bundle: DetailBundle }) {
  const equipment = bundle.equipment;
  const toysNeedingSetup = (equipment.toys ?? []).filter((toy) => toy.status !== 'Ready');
  const openRequests = [
    ...toysNeedingSetup.map((toy) => ({
      id: toy.id,
      title: toy.name + ' needs setup',
      area: 'Interactive Toy',
      detail: 'Marked as "Needs Setup" in the model\'s streaming space settings.',
    })),
    ...(equipment.device ? [] : [{ id: 'device', title: 'No streaming device selected', area: 'Hardware', detail: 'The model has not chosen a device (Phone / Laptop + Webcam) yet.' }]),
    ...(equipment.internet ? [] : [{ id: 'internet', title: 'Internet speed not confirmed', area: 'Streaming Space', detail: 'The model has not recorded their internet upload speed.' }]),
  ];

  return (
    <div className="space-y-5">
      <SectionCard title="Hardware Inventory" icon={<Monitor size={15} />}>
        <div className="divide-y divide-white/5">
          <InfoRow label="Device" value={equipment.device} />
          <InfoRow label="Camera / Mic" value={equipment.cameraMic} />
          <InfoRow label="Internet" value={equipment.internet} />
        </div>
      </SectionCard>

      <SectionCard title="Interactive Toys" icon={<Wrench size={15} />}>
        {(equipment.toys ?? []).length === 0 ? (
          <EmptyBlock icon={<Wrench size={16} />} message="No toys registered in the model's space settings." />
        ) : (
          <div className="space-y-2">
            {(equipment.toys ?? []).map((toy) => (
              <div key={toy.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5">
                <p className="text-xs font-medium text-white">{toy.name}</p>
                <Pill tone={toy.status === 'Ready' ? 'success' : 'warning'}>{toy.status}</Pill>
              </div>
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard title="Streaming Space" icon={<Headphones size={15} />}>
        <div className="divide-y divide-white/5">
          <InfoRow label="Room Vibe" value={equipment.roomVibe} />
          <InfoRow label="Lighting" value={equipment.lighting} />
          <InfoRow label="Notes" value={equipment.roomNotes} />
        </div>
      </SectionCard>

      <SectionCard title="Open Equipment / Upgrade Requests" subtitle="Derived from gaps in the model's setup" icon={<HardDrive size={15} />}>
        {openRequests.length === 0 ? (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3.5 py-3 text-xs text-emerald-300">
            <CheckCircle2 size={14} /> All equipment configured — no open requests.
          </div>
        ) : (
          <div className="space-y-2">
            {openRequests.map((request) => (
              <div key={request.id} className="rounded-xl border border-amber-400/30 bg-amber-400/[0.06] px-3.5 py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-white">{request.title}</p>
                  <Pill tone="warning">{request.area}</Pill>
                </div>
                <p className="mt-1 text-[11px] text-[#888888]">{request.detail}</p>
              </div>
            ))}
          </div>
        )}
        {bundle.shifts.length > 0 && (
          <p className="mt-3 text-[10px] text-[#666666]">
            Next shift for this model: {fmtDdMmYyyy(nextShiftIso(bundle))} — resolve open requests before then.
          </p>
        )}
      </SectionCard>
    </div>
  );
}

function nextShiftIso(bundle: DetailBundle): string {
  const todayIso = new Date().toISOString().slice(0, 10);
  const upcoming = bundle.shifts
    .filter((shift) => shift.date >= todayIso)
    .sort((a, b) => a.date.localeCompare(b.date));
  return upcoming[0]?.date ?? bundle.shifts[0]?.date ?? '';
}
