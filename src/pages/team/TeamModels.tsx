import { useEffect, useMemo, useState } from 'react';
import {
  CalendarClock,
  Clock,
  Layers,
  TriangleAlert,
  UserCog,
  Users,
} from 'lucide-react';
import TeamGate from '@/pages/team/TeamGate';
import { subscribe } from '@/lib/snapshotStore';
import { loadActiveTeamMember } from '@/lib/teamViewing';
import {
  buildModelSummary,
  fmtDdMmYyyy,
  fmtTime12,
  loadAssignedModelSummaries,
  type AssignedModelSummary,
} from '@/lib/teamModels';
import { ModelDetailSlideOver } from '@/pages/team/ModelDetailSlideOver';
import { EmptyBlock, Pill } from '@/pages/team/teamModelsUi';

function stagePillTone(stage: string): 'success' | 'accent' | 'warning' | 'neutral' {
  if (stage === 'Active') return 'success';
  if (stage === 'Trial') return 'accent';
  if (stage === 'Paused') return 'warning';
  return 'neutral';
}

function TeamModelsInner() {
  const [member, setMember] = useState(() => loadActiveTeamMember());
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    return subscribe(() => setMember(loadActiveTeamMember()));
  }, []);

  const models = useMemo(() => loadAssignedModelSummaries(member), [member]);
  const openModel = openId ? models.find((model) => model.id === openId) ?? null : null;

  const totalStrikes = models.reduce((sum, model) => sum + model.strikes, 0);
  const underHours = models.filter((model) => model.weeklyHours < 20).length;
  const pendingRequests = models.reduce((sum, model) => sum + model.pendingBioRequests, 0);

  if (!member) return null;

  return (
    <div>
      <div className="mb-8">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]">
            <Users size={20} />
          </span>
          <h1 className="text-3xl font-semibold tracking-tight text-white">Assigned Models</h1>
        </div>
        <p className="mt-2 text-sm text-[#888888]">
          {models.length === 1
            ? 'The one model assigned to you.'
            : models.length + ' models assigned to you.'}{' '}
          Click a model to open their role-scoped detail view.
        </p>
      </div>

      {/* KPI row */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
          <p className="text-[11px] tracking-wide text-[#888888]">ASSIGNED MODELS</p>
          <p className="mt-3 text-3xl font-semibold text-white">{models.length}</p>
          <p className="mt-2 text-xs text-[#666666]">Only your assignments — not agency-wide</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
          <p className="text-[11px] tracking-wide text-[#888888]">UNDER 20H THIS WEEK</p>
          <p className={'mt-3 text-3xl font-semibold ' + (underHours > 0 ? 'text-amber-300' : 'text-white')}>{underHours}</p>
          <p className="mt-2 text-xs text-[#666666]">Models below the weekly minimum</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
          <p className="text-[11px] tracking-wide text-[#888888]">PENDING REQUESTS</p>
          <p className={'mt-3 text-3xl font-semibold ' + (pendingRequests > 0 ? 'text-[#FF1493]' : 'text-white')}>{pendingRequests}</p>
          <p className="mt-2 text-xs text-[#666666]">Profile / bio changes awaiting review</p>
        </div>
      </div>

      {/* Roster */}
      <div className="mt-10">
        <h2 className="text-lg font-semibold tracking-tight text-white">YOUR ROSTER</h2>
        <p className="mt-1 text-xs text-[#888888]">Stage name, platforms, status and next shift — dates dd/mm/yyyy</p>

        {models.length === 0 ? (
          <div className="mt-4">
            <EmptyBlock
              icon={<UserCog size={16} />}
              message="No models assigned to you yet. The Admin assigns models from the Staff portal, and they appear here automatically."
            />
          </div>
        ) : (
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {models.map((model) => (
              <ModelCard key={model.id} model={model} onOpen={() => setOpenId(model.id)} />
            ))}
          </div>
        )}
      </div>

      {openModel && member && (
        <ModelDetailSlideOver model={openModel} member={member} onClose={() => setOpenId(null)} />
      )}
    </div>
  );
}

function ModelCard({ model, onOpen }: { model: AssignedModelSummary; onOpen: () => void }) {
  const usernames = Object.entries(model.platformUsernames);
  return (
    <button
      onClick={onOpen}
      className="w-full rounded-2xl border border-white/10 bg-[#0A0A0A] p-5 text-left transition-colors hover:border-[#FF1493]/40"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-base font-semibold text-white">{model.stageName}</p>
          {model.handle && <p className="mt-0.5 text-xs text-[#888888]">@{model.handle}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Pill tone={stagePillTone(model.stage)}>{model.stage}</Pill>
          {model.strikes > 0 && (
            <Pill tone="warning">
              <TriangleAlert size={10} /> {model.strikes} strike{model.strikes > 1 ? 's' : ''}
            </Pill>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {model.platforms.length === 0 ? (
          <span className="text-[11px] text-[#555555]">No streaming platforms assigned</span>
        ) : (
          model.platforms.map((platform) => (
            <span key={platform} className="rounded-full border border-[#FF1493]/30 bg-[#FF1493]/10 px-2.5 py-1 text-[10px] font-semibold text-[#FF1493]">
              {platform}
            </span>
          ))
        )}
      </div>

      {usernames.length > 0 && (
        <div className="mt-3 space-y-1">
          {usernames.slice(0, 4).map(([platform, username]) => (
            <p key={platform} className="text-[11px] text-[#888888]">
              <span className="text-[#666666]">{platform}:</span> <span className="text-[#BBBBBB]">@{username}</span>
            </p>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-3 text-[11px] text-[#888888]">
        <span className="flex items-center gap-1.5">
          <CalendarClock size={12} />
          {model.nextShift
            ? fmtDdMmYyyy(model.nextShift.date) + ' · ' + fmtTime12(model.nextShift.start)
            : 'No upcoming shift'}
        </span>
        <span className="flex items-center gap-1.5">
          <Clock size={12} /> {model.weeklyHours}h this week
        </span>
      </div>
    </button>
  );
}

export default function TeamModels() {
  return <TeamGate path="/team/models">{<TeamModelsInner />}</TeamGate>;
}
