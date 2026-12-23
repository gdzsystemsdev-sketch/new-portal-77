import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CalendarClock,
  Check,
  ListChecks,
  MessageCircle,
  Radio,
  Send,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import type { Creator } from '@/lib/supabase';
import { loadCreators } from '@/lib/creatorStore';
import { readTable, subscribe } from '@/lib/snapshotStore';
import { safeTrim } from '@/lib/strings';
import { fmtDMY, type TeamOnboardingRecord } from '@/lib/teamOnboarding';
import { loadActiveTeamMember } from '@/lib/teamViewing';
import { pendingProfileChangeCount, pushNotice } from '@/lib/profileChanges';
import { fmtTime } from '@/lib/schedule';

const ROLE_PILL_CLASS: Record<string, string> = {
  'Account Manager': 'border-sky-400/30 bg-sky-400/10 text-sky-300',
  'Stream Chatter': 'border-[#FF1493]/30 bg-[#FF1493]/10 text-[#FF1493]',
  'Off-Platform Chatter': 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  'Personal Coach': 'border-amber-400/30 bg-amber-400/10 text-amber-300',
  'Profile Operator': 'border-white/15 bg-white/5 text-[#cccccc]',
  'Tech Support': 'border-white/15 bg-white/5 text-[#888888]',
};

interface ShiftLike {
  shift_date: string;
  start_time: string;
  end_time: string;
}

function minutesOf(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/* Team shifts live in the schedule_shifts table tagged with team_member_id —
   the My Shifts page will write them; until then this is legitimately empty. */
function loadMemberShifts(memberId: string): ShiftLike[] {
  return readTable<Record<string, unknown>>('schedule_shifts')
    .filter((row) => safeTrim(row.team_member_id) === memberId)
    .map((row) => ({
      shift_date: safeTrim(row.shift_date),
      start_time: safeTrim(row.start_time),
      end_time: safeTrim(row.end_time),
    }))
    .filter((shift) => shift.shift_date && shift.start_time && shift.end_time)
    .sort((a, b) => (a.shift_date + a.start_time).localeCompare(b.shift_date + b.start_time));
}

function shiftStatus(shifts: ShiftLike[]): { label: string; subtitle: string; live: boolean } {
  const now = new Date();
  const todayIso =
    now.getFullYear() +
    '-' +
    String(now.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(now.getDate()).padStart(2, '0');
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const today = shifts.filter((shift) => shift.shift_date === todayIso);
  const live = today.find(
    (shift) => nowMinutes >= minutesOf(shift.start_time) && nowMinutes < minutesOf(shift.end_time)
  );
  if (live) return { label: 'Live Now', subtitle: 'Until ' + fmtTime(live.end_time), live: true };

  const upcomingToday = today.find((shift) => minutesOf(shift.start_time) > nowMinutes);
  if (upcomingToday)
    return { label: 'Upcoming', subtitle: 'Today from ' + fmtTime(upcomingToday.start_time), live: false };

  return { label: 'Off Shift', subtitle: 'No shift running right now', live: false };
}

function nextShiftLabel(shifts: ShiftLike[]): { value: string; subtitle: string } {
  const now = new Date();
  const todayIso =
    now.getFullYear() +
    '-' +
    String(now.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(now.getDate()).padStart(2, '0');
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const upcoming = shifts.find(
    (shift) => shift.shift_date > todayIso || (shift.shift_date === todayIso && minutesOf(shift.start_time) > nowMinutes)
  );
  if (!upcoming) return { value: 'None scheduled', subtitle: 'Nothing on the roster yet' };
  const date = fmtDMY(upcoming.shift_date);
  return {
    value: date || upcoming.shift_date,
    subtitle: fmtTime(upcoming.start_time) + ' – ' + fmtTime(upcoming.end_time),
  };
}

interface QuickTile {
  key: string;
  icon: LucideIcon;
  label: string;
  value: string;
  subtitle: string;
  to?: string;
}

export default function TeamDashboard() {
  const navigate = useNavigate();
  const [member, setMember] = useState<TeamOnboardingRecord | null>(() => loadActiveTeamMember());
  const [creators, setCreators] = useState<Creator[]>([]);
  const [escalation, setEscalation] = useState('');
  const [escalationSent, setEscalationSent] = useState('');
  const [escalationError, setEscalationError] = useState('');

  const reload = () => setMember(loadActiveTeamMember());

  useEffect(() => {
    (async () => {
      const { creators: rows } = await loadCreators();
      setCreators(rows);
      reload();
    })();
    const recheck = () => reload();
    window.addEventListener('focus', recheck);
    window.addEventListener('storage', recheck);
    return subscribe(reload);
  }, []);

  const shifts = useMemo(() => (member ? loadMemberShifts(member.id) : []), [member]);

  const assignedCreators = useMemo(() => {
    if (!member) return [];
    return member.assignedModels
      .map((id) => creators.find((creator) => creator.id === id))
      .filter((creator): creator is Creator => Boolean(creator));
  }, [member, creators]);

  const pendingBioCount = useMemo(() => {
    if (!member) return 0;
    const relevant =
      member.roles.includes('Account Manager') || member.roles.includes('Profile Operator');
    if (!relevant) return 0;
    return member.assignedModels.reduce((sum, id) => sum + pendingProfileChangeCount(id), 0);
  }, [member]);

  if (!member || member.status !== 'approved') return null;

  const status = shiftStatus(shifts);
  const next = nextShiftLabel(shifts);
  const roles = member.roles;

  const tiles: QuickTile[] = [];
  const addTile = (tile: QuickTile) => {
    if (!tiles.some((entry) => entry.key === tile.key)) tiles.push(tile);
  };

  const isChatter = roles.includes('Stream Chatter') || roles.includes('Off-Platform Chatter');
  const isManagerish = roles.includes('Account Manager') || roles.includes('Profile Operator');
  const isCoach = roles.includes('Personal Coach');
  const isTech = roles.includes('Tech Support');

  if (isChatter) {
    addTile({
      key: 'shifts',
      icon: CalendarClock,
      label: 'My Shifts',
      value: 'Open',
      subtitle: 'Your duty blocks & schedule',
      to: '/team/schedule',
    });
    addTile({
      key: 'models',
      icon: Users,
      label: 'Assigned Models',
      value: 'Open',
      subtitle: 'Creators you support',
      to: '/team/models',
    });
  }
  if (isManagerish) {
    addTile({
      key: 'models-mgr',
      icon: Users,
      label: 'Assigned Models',
      value: 'Open',
      subtitle: 'Your account roster',
      to: '/team/models',
    });
    addTile({
      key: 'bio-requests',
      icon: ListChecks,
      label: 'Pending Bio Requests',
      value: String(pendingBioCount),
      subtitle:
        pendingBioCount === 0
          ? 'No open bio change requests'
          : 'Awaiting review across your models',
    });
  }
  if (isCoach) {
    addTile({
      key: 'meetings',
      icon: CalendarClock,
      label: 'Meetings',
      value: 'Open',
      subtitle: 'Syncs & coaching check-ins',
      to: '/team/meetings',
    });
    addTile({
      key: 'resources',
      icon: BookOpen,
      label: 'Resource Library',
      value: 'Open',
      subtitle: 'Guides & reference material',
      to: '/team/resources',
    });
  }
  if (isTech) {
    addTile({
      key: 'equipment',
      icon: Wrench,
      label: 'Inventory / Equipment Tickets',
      value: '0',
      subtitle: 'No open equipment tickets yet',
    });
  }

  const sendEscalation = (channel: 'WhatsApp' | 'Telegram') => {
    const body = escalation.trim();
    if (!body) {
      setEscalationError('Write a short message before sending.');
      return;
    }
    pushNotice(
      'admin',
      member.id,
      'Escalation via ' + channel,
      member.fullName + ' escalated: ' + body
    );
    setEscalation('');
    setEscalationError('');
    setEscalationSent('Sent to the agency via ' + channel + ' — logged ' + fmtDMY(new Date().toISOString()));
  };

  return (
    <div>
      {/* Role-aware header */}
      <div className="mb-8 rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#FF1493]/15 text-xl font-semibold text-[#FF1493]">
              {member.fullName.charAt(0).toUpperCase() || '?'}
            </span>
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
                {member.fullName || 'Team Member'}
              </h1>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {roles.length === 0 ? (
                  <span className="text-xs text-[#666666]">No roles granted yet</span>
                ) : (
                  roles.map((role) => (
                    <span
                      key={role}
                      className={
                        'rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ' +
                        (ROLE_PILL_CLASS[role] ?? 'border-white/15 bg-white/5 text-[#888888]')
                      }
                    >
                      {role}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
          {member.timezone && (
            <span className="rounded-full border border-white/10 bg-black/40 px-3.5 py-1.5 text-xs text-[#cccccc]">
              {member.timezone}
            </span>
          )}
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
          <p className="flex items-center gap-1.5 text-[11px] tracking-wide text-[#888888]">
            <Radio size={12} className="text-[#FF1493]" /> ACTIVE SHIFT STATUS
          </p>
          <p
            className={
              'mt-3 text-2xl font-semibold ' + (status.live ? 'text-[#FF1493]' : 'text-white')
            }
          >
            {status.label}
          </p>
          <p className="mt-2 text-xs text-[#666666]">{status.subtitle}</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
          <p className="flex items-center gap-1.5 text-[11px] tracking-wide text-[#888888]">
            <CalendarClock size={12} className="text-[#FF1493]" /> NEXT SHIFT
          </p>
          <p className="mt-3 text-2xl font-semibold text-white">{next.value}</p>
          <p className="mt-2 text-xs text-[#666666]">{next.subtitle}</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
          <p className="flex items-center gap-1.5 text-[11px] tracking-wide text-[#888888]">
            <Users size={12} className="text-[#FF1493]" /> ASSIGNED MODELS
          </p>
          <p className="mt-3 text-2xl font-semibold text-white">{assignedCreators.length}</p>
          <p className="mt-2 truncate text-xs text-[#666666]">
            {assignedCreators.length === 0
              ? 'No models assigned yet'
              : assignedCreators.map((creator) => creator.display_name).join(', ')}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
          <p className="flex items-center gap-1.5 text-[11px] tracking-wide text-[#888888]">
            <ListChecks size={12} className="text-[#FF1493]" /> PENDING TASKS
          </p>
          <p className="mt-3 text-2xl font-semibold text-white">{pendingBioCount}</p>
          <p className="mt-2 text-xs text-[#666666]">
            {pendingBioCount === 0
              ? 'No open tasks for your roles'
              : 'Pending bio requests across your assigned models'}
          </p>
        </div>
      </div>

      {/* Role-aware quick actions */}
      <h2 className="mb-4 mt-10 text-sm font-bold uppercase tracking-wide text-[#888888]">
        Quick Actions
      </h2>
      {tiles.length === 0 && !isChatter ? (
        <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-8 text-center">
          <p className="text-sm text-[#666666]">
            No quick actions yet — quick actions appear once roles are granted to your profile.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {tiles.map((tile) => {
            const Icon = tile.icon;
            const content = (
              <>
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]">
                    <Icon size={18} />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-white">{tile.label}</p>
                    <p className="mt-0.5 truncate text-xs text-[#666666]">{tile.subtitle}</p>
                  </div>
                </div>
                <div className="mt-4 flex items-center justify-between">
                  <span className="text-lg font-semibold text-white">{tile.value}</span>
                  {tile.to && <ArrowRight size={16} className="text-[#FF1493]" />}
                </div>
              </>
            );
            return tile.to ? (
              <button
                key={tile.key}
                onClick={() => navigate(tile.to!)}
                className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5 text-left transition-colors hover:border-[#FF1493]/50"
              >
                {content}
              </button>
            ) : (
              <div key={tile.key} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
                {content}
              </div>
            );
          })}

          {/* Escalation card — chatters only */}
          {isChatter && (
            <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5 sm:col-span-2 xl:col-span-1">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FF1493]/15 text-[#FF1493]">
                  <Send size={18} />
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">Escalate</p>
                  <p className="mt-0.5 text-xs text-[#666666]">Flag something urgent to the agency</p>
                </div>
              </div>
              <textarea
                value={escalation}
                onChange={(e) => {
                  setEscalation(e.target.value);
                  setEscalationError('');
                }}
                rows={3}
                placeholder="e.g. Model is offline, stream down — need cover"
                className="mt-4 min-h-[72px] w-full resize-none rounded-xl border border-white/10 bg-[#111111] px-3.5 py-2.5 text-sm text-white placeholder:text-[#555555] outline-none transition-colors focus:border-[#FF1493]"
              />
              {escalationError && (
                <p className="mt-2 text-xs text-red-300">{escalationError}</p>
              )}
              {escalationSent ? (
                <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                  <Check size={14} /> {escalationSent}
                </p>
              ) : (
                <div className="mt-3 flex gap-2">
                  <button
                    onClick={() => sendEscalation('WhatsApp')}
                    className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-400/10 text-xs font-bold text-emerald-300 transition-colors hover:border-emerald-400"
                  >
                    <MessageCircle size={14} /> WhatsApp
                  </button>
                  <button
                    onClick={() => sendEscalation('Telegram')}
                    className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-sky-400/40 bg-sky-400/10 text-xs font-bold text-sky-300 transition-colors hover:border-sky-400"
                  >
                    <Send size={14} /> Telegram
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
