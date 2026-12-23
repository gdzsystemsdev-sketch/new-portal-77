/* Team Overview — admin, read-only snapshot of everything one team member has
   across the Admin/Team/Model portals. 100% local-only: reads the shared
   snapshot store (localStorage, baseline projectSnapshot.json). Zero Supabase,
   zero network. No seed/mock data — every figure is derived from real records
   and falls back to "—". */

import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarX, ChevronDown, ClipboardList, Clock, History, SquareTerminal as TerminalSquare, Upload, Users, Wallet } from 'lucide-react';
import { readTable, subscribe } from '@/lib/snapshotStore';
import { safeArr, safeObj, safeTrim } from '@/lib/strings';
import { loadSectionState, saveSectionState } from '@/lib/sectionState';
import {
  loadTeamRecords,
  paySummary,
  PAY_STRUCTURE_LABELS,
  promotionShortSummary,
  type PayStructureType,
  type PromotionChange,
  type TeamOnboardingRecord,
} from '@/lib/teamOnboarding';
import {
  assignmentsOf,
  durationMinutes,
  fmtDmY,
  fmtDuration,
  fmtTime,
  type Shift,
} from '@/lib/schedule';
import { loadTimeOff } from '@/lib/teamAssignments';
import { loadResources } from '@/lib/teamResources';
import {
  loadCoachingEntries,
  loadHandoffNotes,
  loadModelEscalations,
} from '@/lib/teamModels';

interface CreatorNameRow {
  id: string;
  display_name: string;
}

/* schedule.ts loadShifts is Supabase-backed — read the snapshot store directly. */
function loadLocalShifts(): Shift[] {
  return readTable<Record<string, unknown>>('schedule_shifts')
    .map((row) => safeObj(row) as unknown as Shift)
    .filter((shift) => safeTrim(shift.id) !== '')
    .sort((a, b) => a.shift_date.localeCompare(b.shift_date) || a.start_time.localeCompare(b.start_time));
}

function loadCreatorNames(): CreatorNameRow[] {
  return readTable<Record<string, unknown>>('creators')
    .map((row) => ({
      id: safeTrim(row.id),
      display_name: safeTrim(row.display_name) || safeTrim(row.name) || safeTrim(row.stage_name) || safeTrim(row.id),
    }))
    .filter((row) => row.id !== '');
}

const ACCENT = '#FF1493';
const SECTIONS_KEY = 'minicookies_team_overview_sections';

const SECTION_IDS = [
  'onboarding',
  'roles',
  'promotions',
  'models',
  'shifts',
  'timeoff',
  'activity',
  'raw',
] as const;
type SectionKey = (typeof SECTION_IDS)[number];

const SECTION_DEFAULTS: Record<SectionKey, boolean> = {
  onboarding: true,
  roles: true,
  promotions: false,
  models: false,
  shifts: false,
  timeoff: false,
  activity: false,
  raw: false,
};

/* ---------- Formatting (strict dd/mm/yyyy) ---------- */

function fmtStamp(value: unknown): string {
  const raw = safeTrim(value);
  if (!raw) return '';
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return raw.slice(0, 16);
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    pad(date.getDate()) + '/' + pad(date.getMonth() + 1) + '/' + date.getFullYear() +
    ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
  );
}

function dash(value: number): string {
  return value === 0 ? '—' : String(value);
}

function itemsLabel(count: number): string {
  return count + (count === 1 ? ' item' : ' items');
}

/* ---------- Small shared pieces (same styling as Model Overview) ---------- */

function Pill({ text, tone = 'neutral' }: { text: string; tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'accent' }) {
  const tones: Record<string, string> = {
    neutral: 'border-white/15 bg-white/5 text-[#888888]',
    good: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
    warn: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
    bad: 'border-red-400/30 bg-red-400/10 text-red-300',
    accent: 'border-[#FF1493]/40 bg-[#FF1493]/10 text-[#FF1493]',
  };
  return <span className={'inline-block rounded-full border px-2.5 py-0.5 text-xs ' + tones[tone]}>{text}</span>;
}

type IconType = React.ComponentType<{ size?: number | string; className?: string; style?: React.CSSProperties }>;

function Accordion(props: {
  id: SectionKey;
  title: string;
  subtitle: string;
  icon: IconType;
  count: number;
  countLabel?: string;
  lastUpdated: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  const Icon = props.icon;
  return (
    <section id={props.id} className="scroll-mt-24 overflow-hidden rounded-2xl border border-white/10 bg-[#0A0A0A]">
      <button
        onClick={props.onToggle}
        aria-expanded={props.open}
        className="flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-white/[0.03] sm:px-6"
      >
        <Icon size={18} style={{ color: ACCENT }} className="shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-base font-semibold tracking-tight text-white sm:text-lg">{props.title}</span>
          <span className="mt-0.5 block truncate text-xs text-[#888888]">{props.subtitle}</span>
        </span>
        <span className="shrink-0 rounded-full border border-[#FF1493]/40 bg-[#FF1493]/10 px-2.5 py-0.5 text-xs font-medium text-[#FF1493]">
          {props.countLabel ?? itemsLabel(props.count)}
</span>
        <span className="hidden shrink-0 text-xs text-[#888888] lg:block">
          {props.lastUpdated ? 'Updated ' + props.lastUpdated : 'No updates yet'}
        </span>
        <ChevronDown
          size={17}
          className={'shrink-0 text-[#888888] transition-transform duration-300 ' + (props.open ? 'rotate-180' : '')}
        />
      </button>
      {props.open && <div className="border-t border-white/10 px-5 py-5 sm:px-6">{props.children}</div>}
    </section>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-white/5 bg-black/40 p-4">
      <p className="mb-2 text-xs font-medium uppercase tracking-wide" style={{ color: ACCENT }}>
        {title}
      </p>
      {children}
    </div>
  );
}

function FieldRow({ label, value }: { label: string; value: string | number | boolean }) {
  const display =
    typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value).trim() === '' ? '—' : String(value);
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-white/5 py-2 last:border-0">
      <span className="shrink-0 text-xs text-[#888888]">{label}</span>
      <span className={'text-right text-sm ' + (display === '—' ? 'text-[#666666]' : 'font-medium text-white')}>
        {display}
      </span>
    </div>
  );
}

function EmptyNote({ text }: { text: string }) {
  return <p className="rounded-lg border border-white/5 bg-black/40 px-4 py-3 text-sm text-[#666666]">{text}</p>;
}

function promotionDiffStyle(change: PromotionChange): string {
  if (change.direction === 'added') return 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300';
  if (change.direction === 'removed') return 'border-red-400/30 bg-red-400/10 text-red-300';
  return 'border-[#FF1493]/40 bg-[#FF1493]/10 text-[#FF1493]';
}

function promotionChangeText(change: PromotionChange): string {
  if (change.direction === 'added') return '+ ' + change.to;
  if (change.direction === 'removed') return '- ' + change.from;
  return change.label + ': ' + change.from + ' \u2192 ' + change.to;
}

function PromotionRow({
  entry,
  modelName,
}: {
  entry: TeamOnboardingRecord['promotionHistory'][number];
  modelName: (id: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const changes = entry.changes ?? [];
  const hasChanges = changes.length > 0;
  const summary = promotionShortSummary(changes, safeTrim(entry.title) || 'Update');

  return (
    <li className="relative">
      <span
        className="absolute -left-[26px] top-1 h-2.5 w-2.5 rounded-full border-2 border-[#0A0A0A]"
        style={{ backgroundColor: ACCENT }}
      />
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/5 bg-[#111111] px-4 py-3 text-left transition-colors hover:border-white/20"
      >
        <span className="min-w-0">
          <span className="text-xs font-bold" style={{ color: ACCENT }}>
            {safeTrim(entry.date) || '\u2014'}
          </span>
          <span className="ml-2 text-sm font-semibold text-white">{summary}</span>
        </span>
        <ChevronDown
          size={15}
          className={'shrink-0 text-[#666666] transition-transform duration-200 ' + (open ? 'rotate-180' : '')}
        />
      </button>
      {open && (
        <div className="border-t border-white/5 px-4 pb-3 pt-2.5">
          {!hasChanges ? (
            <div className="space-y-1">
              {entry.roles.length > 0 && <p className="text-xs text-[#888888]">Roles: {entry.roles.join(', ')}</p>}
              {entry.assignedModels.length > 0 && (
                <p className="text-xs text-[#888888]">Models: {entry.assignedModels.map(modelName).join(', ')}</p>
              )}
              {entry.pay && <p className="text-xs text-[#888888]">Pay: {paySummary(entry.pay)}</p>}
              {safeTrim(entry.note) && (
                <p className="text-xs leading-relaxed text-[#BBBBBB]">{safeTrim(entry.note)}</p>
              )}
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {changes.map((change, index) => (
                <span
                  key={change.field + '-' + index}
                  className={
                    'inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold ' +
                    promotionDiffStyle(change)
                  }
                >
                  {promotionChangeText(change)}
                  {change.delta && <span className="ml-1.5 font-bold opacity-80">({change.delta})</span>}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/* ---------- Derived member data (all read-time, nothing stored) ---------- */

interface MemberSlot {
  shift: Shift;
  role: string;
  status: string;
  extraHours: number;
}

function slotsForMember(shifts: Shift[], memberId: string): MemberSlot[] {
  const rows: MemberSlot[] = [];
  for (const shift of shifts) {
    for (const assignment of assignmentsOf(shift)) {
      if (assignment.assignedMemberId !== memberId) continue;
      rows.push({
        shift,
        role: safeTrim(assignment.role) || 'Team',
        status: assignment.status,
        extraHours: typeof assignment.extraHours === 'number' && assignment.extraHours > 0 ? assignment.extraHours : 0,
      });
    }
  }
  return rows.sort(
    (a, b) =>
      a.shift.shift_date.localeCompare(b.shift.shift_date) || a.shift.start_time.localeCompare(b.shift.start_time)
  );
}

interface ActivityEntry {
  id: string;
  stamp: string; // ISO
  kind: string;
  detail: string;
}

function activityFor(member: TeamOnboardingRecord, creators: CreatorNameRow[]): ActivityEntry[] {
  const entries: ActivityEntry[] = [];

  for (const resource of loadResources()) {
    if (safeTrim(resource.uploadedById) !== member.id) continue;
    entries.push({
      id: 'res-' + resource.id,
      stamp: safeTrim(resource.uploadedAt),
      kind: 'Resource Upload',
      detail: 'Uploaded "' + (safeTrim(resource.title) || resource.fileName) + '" to the Team Resource Library',
    });
  }

  for (const creator of creators) {
    for (const entry of loadCoachingEntries(member.id, creator.id)) {
      entries.push({
        id: 'coach-' + entry.id,
        stamp: safeTrim(entry.createdAt),
        kind: 'Coaching Note',
        detail:
          (safeTrim(entry.title) || 'Coaching note') + (safeTrim(entry.body) ? ' — ' + safeTrim(entry.body) : ''),
      });
    }
    for (const note of loadHandoffNotes(creator.id)) {
      if (safeTrim(note.author) !== safeTrim(member.fullName)) continue;
      entries.push({
        id: 'hand-' + note.id,
        stamp: safeTrim(note.createdAt),
        kind: 'Shift Handoff Note',
        detail: safeTrim(note.body) || 'Handoff note for ' + creator.display_name,
      });
    }
    for (const esc of loadModelEscalations(creator.id)) {
      if (safeTrim(esc.from) !== safeTrim(member.fullName)) continue;
      entries.push({
        id: 'esc-' + esc.id,
        stamp: safeTrim(esc.createdAt),
        kind: 'Escalation (' + esc.channel + ')',
        detail: safeTrim(esc.body) || 'Escalation for ' + creator.display_name,
      });
    }
  }

  return entries.sort((a, b) => b.stamp.localeCompare(a.stamp));
}

/* ---------- Raw record inspector ---------- */

function collectRawMemberRecord(member: TeamOnboardingRecord, memberId: string) {
  const mentionsMember = (row: Record<string, unknown>): boolean =>
    safeTrim(row.member_id) === memberId ||
    safeTrim(row.memberId) === memberId ||
    safeTrim(row.team_member_id) === memberId ||
    safeTrim(row.uploadedById) === memberId ||
    (Array.isArray(row.assignments) &&
      safeArr<Record<string, unknown>>(row.assignments, (entry) => entry).some(
        (slot) => safeTrim(safeObj(slot).assignedMemberId) === memberId
      ));

  return {
    memberRecord: JSON.parse(JSON.stringify(member)) as Record<string, unknown>,
    relatedShifts: readTable<Record<string, unknown>>('schedule_shifts').filter(mentionsMember),
    timeOff: readTable<Record<string, unknown>>('team_time_off').filter(mentionsMember),
    resources: readTable<Record<string, unknown>>('team_resources').filter(mentionsMember),
  };
}

/* ---------- Page ---------- */

export default function TeamOverview() {
  const navigate = useNavigate();
  const params = useParams();
  const routeId = safeTrim(params.memberId);

  const [records, setRecords] = useState<TeamOnboardingRecord[]>([]);
  const [creators, setCreators] = useState<CreatorNameRow[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [openIds, setOpenIds] = useState<Set<SectionKey>>(() => {
    const state = loadSectionState(SECTIONS_KEY, SECTION_DEFAULTS);
    return new Set(SECTION_IDS.filter((key) => state[key]));
  });

  useEffect(() => {
    const reload = () => {
      setRecords(loadTeamRecords());
      setShifts(loadLocalShifts());
      setCreators(loadCreatorNames());
    };
    reload();
    return subscribe(reload);
  }, []);

  useEffect(() => {
    if (routeId && routeId !== selectedId) setSelectedId(routeId);
  }, [routeId, selectedId]);

  const toggle = (id: SectionKey) =>
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      saveSectionState(
        SECTIONS_KEY,
        Object.fromEntries(SECTION_IDS.map((key) => [key, next.has(key)])) as Record<SectionKey, boolean>
      );
      return next;
    });
  const expandAll = () => setOpenIds(new Set(SECTION_IDS));
  const collapseAll = () => setOpenIds(new Set());

  const jump = (id: string) => {
    setOpenIds((prev) => new Set(prev).add(id as SectionKey));
    window.requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const member = records.find((entry) => entry.id === selectedId) ?? null;
  const slots = useMemo(() => (member ? slotsForMember(shifts, member.id) : []), [member, shifts]);
  const timeOff = useMemo(() => (member ? loadTimeOff().filter((row) => row.memberId === member.id) : []), [member]);
  const activity = useMemo(() => (member ? activityFor(member, creators) : []), [member, creators]);

  if (records.length === 0) {
    return (
      <div className="min-h-screen" style={{ backgroundColor: '#000000' }}>
        <button
          onClick={() => navigate('/team')}
          className="mb-6 inline-flex items-center gap-2 text-sm text-[#888888] transition-colors hover:text-white"
        >
          <ArrowLeft size={15} /> Back to Team Management
        </button>
        <div className="flex min-h-[280px] flex-col items-center justify-center gap-3 rounded-2xl border border-white/10 bg-[#0A0A0A] p-10 text-center">
          <Users size={26} className="text-[#666666]" />
          <p className="text-sm font-medium text-white">No team records yet</p>
          <p className="max-w-sm text-xs leading-relaxed text-[#666666]">
            Team members appear here after they submit onboarding and an administrator approves them.
          </p>
        </div>
      </div>
    );
  }

  if (!member) {
    return (
      <div className="min-h-screen" style={{ backgroundColor: '#000000' }}>
        <button
          onClick={() => navigate('/team')}
          className="mb-6 inline-flex items-center gap-2 text-sm text-[#888888] transition-colors hover:text-white"
        >
          <ArrowLeft size={15} /> Back to Team Management
        </button>
        <div className="mb-8">
          <h1 className="text-3xl font-semibold tracking-tight text-white">
            Team Overview <span style={{ color: ACCENT }}>.</span>
          </h1>
          <p className="mt-2 text-sm text-[#888888]">
            A live, read-only snapshot of everything a team member has across the portals.
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
          <p className="mb-3 text-xs font-medium uppercase tracking-wide text-[#888888]">Select a team member</p>
          <div className="flex flex-wrap gap-2">
            {records.map((entry) => (
              <button
                key={entry.id}
                onClick={() => {
                  setSelectedId(entry.id);
                  navigate('/team-overview/' + entry.id, { replace: true });
                }}
                className="rounded-full border border-white/10 bg-black/40 px-4 py-2 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/40 hover:text-white"
              >
                {safeTrim(entry.fullName) || entry.id}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  /* ---------- Derived KPIs ---------- */
  const assignedShiftIds = new Set(slots.map((slot) => slot.shift.id));
  const hoursMinutes = slots.reduce((sum, slot) => sum + durationMinutes(slot.shift) + slot.extraHours * 60, 0);
  const coversCompleted = slots.filter(
    (slot) => slot.status === 'confirmed' && safeTrim(slot.shift.status) === 'Completed'
  ).length;
  const promotions = member.promotionHistory ?? [];
  const approvedEntry = promotions.find((entry) => safeTrim(entry.title) === 'Approved & onboarded');

  const kpis = [
    { label: 'Assigned Shifts', value: dash(assignedShiftIds.size) },
    { label: 'Hours Logged', value: hoursMinutes === 0 ? '—' : fmtDuration(hoursMinutes) },
    { label: 'Covers Completed', value: dash(coversCompleted) },
    { label: 'Time Off Taken', value: dash(timeOff.length) },
    { label: 'Promotions / Updates', value: dash(promotions.length) },
    { label: 'Uploads / Activity', value: dash(activity.length) },
  ];

  const activityStamp = activity[0]?.stamp ? fmtStamp(activity[0].stamp) : '';
  const promotionStamp = promotions[0]?.date ? safeTrim(promotions[0].date) : '';
  const shiftStamp = slots.length > 0 ? fmtDmY(slots[slots.length - 1].shift.shift_date) : '';
  const modelName = (id: string) =>
    safeTrim(creators.find((c) => c.id === id)?.display_name) || safeTrim(id) || 'Unknown model';
  const pay = member.pay;

  const rawRecord = collectRawMemberRecord(member, member.id);

  return (
    <div className="space-y-6" style={{ backgroundColor: '#000000' }}>
      <button
        onClick={() => navigate('/team')}
        className="mb-1 inline-flex items-center gap-2 text-sm text-[#888888] transition-colors hover:text-white"
      >
        <ArrowLeft size={15} /> Back to Team Management
      </button>

      {/* ---------- Identity, badges, KPIs ---------- */}
      <section className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-wrap items-center gap-4">
            <div
              className="flex h-12 w-12 items-center justify-center rounded-xl text-lg font-semibold"
              style={{ backgroundColor: ACCENT + '26', color: ACCENT }}
            >
              {(safeTrim(member.fullName) || '?').charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-lg font-semibold text-white">{safeTrim(member.fullName) || 'Unnamed member'}</p>
              <p className="truncate text-xs text-[#888888]">
                {[member.telegram, member.whatsapp, member.discord].filter(Boolean).join(' · ') || 'No contact handles yet'}
              </p>
            </div>
          </div>
          <div className="relative w-full sm:w-64">
            <select
              value={selectedId}
              onChange={(e) => {
                const id = safeTrim(e.target.value);
                setSelectedId(id);
                navigate(id ? '/team-overview/' + id : '/team-overview', { replace: true });
              }}
              className="w-full appearance-none rounded-lg border border-white/10 bg-black/50 px-3 py-2.5 text-sm text-white outline-none transition-colors focus:border-[#FF1493]/60"
            >
              {records.map((entry) => (
                <option key={entry.id} value={entry.id} className="bg-[#111111]">
                  {safeTrim(entry.fullName) || entry.id}
                </option>
              ))}
            </select>
            <ChevronDown size={14} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#888888]" />
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Pill
            text={member.status === 'approved' ? 'Active' : member.status === 'pending' ? 'Pending' : member.status}
            tone={member.status === 'approved' ? 'good' : 'warn'}
          />
          {(member.roles.length > 0 ? member.roles : member.requestedRole ? [member.requestedRole] : []).map((role) => (
            <Pill key={role} text={role} tone="accent" />
          ))}
          <Pill
            text={
              member.assignedModels.length === 0
                ? 'No assigned models'
                : member.assignedModels.length + ' assigned model' + (member.assignedModels.length === 1 ? '' : 's')
            }
            tone="neutral"
          />
          <Pill text={'Pay: ' + paySummary(pay)} tone={pay ? 'good' : 'neutral'} />
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {kpis.map((kpi) => (
            <div key={kpi.label} className="rounded-xl border border-white/5 bg-black/40 p-4">
              <p className="text-[10px] tracking-wide text-[#888888]">{kpi.label}</p>
              <p className="mt-1.5 truncate text-lg font-semibold text-white">{kpi.value}</p>
            </div>
          ))}
        </div>

        <div className="mt-5 flex flex-wrap gap-2">
          {([
            ['onboarding', 'Onboarding & Profile'],
            ['roles', 'Roles & Pay'],
            ['promotions', 'Promotion History'],
            ['models', 'Assigned Models'],
            ['shifts', 'Shifts & Extra Hours'],
            ['timeoff', 'Time Off'],
            ['activity', 'Activity Log'],
            ['raw', 'Raw Record'],
          ] as [SectionKey, string][]).map(([id, label]) => (
            <button
              key={id}
              onClick={() => jump(id)}
              className="rounded-full border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/40 hover:text-white"
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {/* ---------- Expand / Collapse All ---------- */}
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-[#888888]">
          {openIds.size} of {SECTION_IDS.length} sections expanded
        </p>
        <div className="flex gap-2">
          <button
            onClick={expandAll}
            className="rounded-lg border border-[#FF1493]/40 bg-[#FF1493]/10 px-3 py-1.5 text-xs font-medium text-[#FF1493] transition-opacity hover:opacity-85"
          >
            Expand All
          </button>
          <button
            onClick={collapseAll}
            className="rounded-lg border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-[#888888] transition-colors hover:text-white"
          >
            Collapse All
          </button>
        </div>
      </div>

      {/* ---------- Onboarding & Profile ---------- */}
      <Accordion
        id="onboarding"
        title="Onboarding & Profile"
        subtitle="Application, approval date, location and contact details"
        icon={ClipboardList}
        count={1}
        countLabel="Profile"
        lastUpdated={safeTrim(member.submittedAt)}
        open={openIds.has('onboarding')}
        onToggle={() => toggle('onboarding')}
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <Group title="Application">
            <FieldRow label="Status" value={member.status === 'approved' ? 'Active (approved)' : member.status === 'pending' ? 'Pending Admin Approval' : member.status} />
            <FieldRow label="Submitted On" value={safeTrim(member.submittedAt) || '—'} />
            <FieldRow label="Approved On" value={safeTrim(approvedEntry?.date) || '—'} />
            <FieldRow label="Requested Role" value={safeTrim(member.requestedRole) || '—'} />
          </Group>
          <Group title="Location & Contact">
            <FieldRow label="Country / City" value={safeTrim(member.location) || '—'} />
            <FieldRow label="Timezone" value={safeTrim(member.timezone) || '—'} />
            <FieldRow label="Telegram" value={safeTrim(member.telegram) || '—'} />
            <FieldRow label="WhatsApp" value={safeTrim(member.whatsapp) || '—'} />
            <FieldRow label="Discord" value={safeTrim(member.discord) || '—'} />
          </Group>
        </div>
        <div className="mt-4">
          <Group title="Admin Notes">
            {safeTrim(member.adminNote) ? (
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-white">{safeTrim(member.adminNote)}</p>
            ) : (
              <EmptyNote text="No admin notes recorded for this member." />
            )}
          </Group>
        </div>
      </Accordion>

      {/* ---------- Roles, Access & Pay Structure ---------- */}
      <Accordion
        id="roles"
        title="Roles, Access & Pay Structure"
        subtitle="Granted roles, permission overrides and the current pay structure"
        icon={Wallet}
        count={member.roles.length + member.permissions.length}
        countLabel={member.roles.length + ' roles'}
        lastUpdated={promotionStamp}
        open={openIds.has('roles')}
        onToggle={() => toggle('roles')}
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <Group title="Granted Roles">
            {member.roles.length === 0 ? (
              <EmptyNote text="No roles granted yet — roles are set when an admin approves the application." />
            ) : (
              <div className="flex flex-wrap gap-2">
                {member.roles.map((role) => (
                  <Pill key={role} text={role} tone="accent" />
                ))}
              </div>
            )}
          </Group>
          <Group title="Permission Overrides">
            {member.permissions.length === 0 ? (
              <EmptyNote text="No permission overrides set." />
            ) : (
              <div className="flex flex-wrap gap-2">
                {member.permissions.map((perm) => (
                  <Pill key={perm} text={perm} tone="warn" />
                ))}
              </div>
            )}
          </Group>
        </div>
        <div className="mt-4">
          <Group title="Pay Structure">
            {!pay ? (
              <EmptyNote text="No pay structure set — it is assigned with approval or via Promote / Manage Roles & Access." />
            ) : (
              <>
                <FieldRow label="Type" value={PAY_STRUCTURE_LABELS[pay.type as PayStructureType] ?? pay.type} />
                {pay.type === 'fixed' && (
                  <FieldRow
                    label="Flat Fee"
                    value={(pay.flatFee || 0).toFixed(2) + ' ' + (safeTrim(pay.currency) || 'USD') + ' ' + (safeTrim(pay.flatPeriod) || 'per month')}
                  />
                )}
                {(pay.type === 'hourly' || pay.type === 'hourly_percentage') && (
                  <FieldRow label="Hourly Rate" value={(safeTrim(pay.currency) || 'USD') + ' ' + (pay.hourlyRate || 0) + '/hr'} />
                )}
                {(pay.type === 'percentage' || pay.type === 'hourly_percentage') && (
                  <FieldRow label="Commission %" value={(pay.commissionPct || 0) + '%'} />
                )}
                <FieldRow label="Currency" value={safeTrim(pay.currency) || '—'} />
                <FieldRow label="Pay Notes" value={safeTrim(pay.notes) || '—'} />
              </>
            )}
          </Group>
        </div>
      </Accordion>

      {/* ---------- Promotion & Change History ---------- */}
      <Accordion
        id="promotions"
        title="Promotion & Change History"
        subtitle="Chronological approvals, promotions and access changes"
        icon={History}
        count={promotions.length}
        lastUpdated={promotionStamp}
        open={openIds.has('promotions')}
        onToggle={() => toggle('promotions')}
      >
        {promotions.length === 0 ? (
          <EmptyNote text="No promotions or changes logged yet." />
        ) : (
          <ol className="relative space-y-3 border-l border-white/10 pl-5">
            {promotions.map((entry) => (
              <PromotionRow key={safeTrim(entry.id)} entry={entry} modelName={modelName} />
            ))}
          </ol>
        )}
      </Accordion>

      {/* ---------- Assigned Models & Coverage ---------- */}
      <Accordion
        id="models"
        title="Assigned Models & Coverage"
        subtitle="Linked models and this member's confirmed / needs-cover stream assignments"
        icon={Users}
        count={member.assignedModels.length}
        countLabel={member.assignedModels.length + ' models'}
        lastUpdated=""
        open={openIds.has('models')}
        onToggle={() => toggle('models')}
      >
        <div className="grid gap-4 lg:grid-cols-2">
          <Group title="Assigned Models">
            {member.assignedModels.length === 0 ? (
              <EmptyNote text="No models assigned — assign models via Promote / Manage Roles & Access." />
            ) : (
              <div className="flex flex-wrap gap-2">
                {member.assignedModels.map((id) => (
                  <Pill key={id} text={modelName(id)} tone="accent" />
                ))}
              </div>
            )}
          </Group>
          <Group title="Stream Assignment Coverage">
            {slots.length === 0 ? (
              <EmptyNote text="No stream assignments yet — assignments appear once streams are booked and staffed." />
            ) : (
              <>
                <FieldRow label="Confirmed Slots" value={String(slots.filter((slot) => slot.status === 'confirmed').length)} />
                <FieldRow label="Needs Cover Slots" value={String(slots.filter((slot) => slot.status === 'needs_cover').length)} />
                <FieldRow label="Unassigned / Open Slots" value={String(slots.filter((slot) => slot.status === 'unassigned').length)} />
              </>
            )}
          </Group>
        </div>
      </Accordion>

      {/* ---------- Shifts & Extra Hours ---------- */}
      <Accordion
        id="shifts"
        title="Shifts & Extra Hours"
        subtitle="Scheduled streams this member is assigned to, with durations and admin extra hours"
        icon={Clock}
        count={slots.length}
        countLabel={slots.length + ' slots'}
        lastUpdated={shiftStamp}
        open={openIds.has('shifts')}
        onToggle={() => toggle('shifts')}
      >
        {slots.length === 0 ? (
          <EmptyNote text="No shifts assigned yet." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase tracking-wide text-[#888888]">
                  <th className="px-3 py-2.5 font-medium">Date</th>
                  <th className="px-3 py-2.5 font-medium">Time Window</th>
                  <th className="px-3 py-2.5 font-medium">Duration</th>
                  <th className="px-3 py-2.5 font-medium">Role</th>
                  <th className="px-3 py-2.5 font-medium">Linked Model</th>
                  <th className="px-3 py-2.5 font-medium">Shift Status</th>
                  <th className="px-3 py-2.5 font-medium">Slot Status</th>
                  <th className="px-3 py-2.5 font-medium">Extra Hours</th>
                </tr>
              </thead>
              <tbody>
                {slots.map((slot, index) => (
                  <tr
                    key={slot.shift.id + '-' + index}
                    className="border-b border-white/5 text-[#888888] last:border-0 hover:bg-white/[0.03]"
                  >
                    <td className="whitespace-nowrap px-3 py-2.5 text-white">{fmtDmY(slot.shift.shift_date)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {fmtTime(slot.shift.start_time)} – {fmtTime(slot.shift.end_time)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">{fmtDuration(durationMinutes(slot.shift) + slot.extraHours * 60)}</td>
                    <td className="px-3 py-2.5">{slot.role}</td>
                    <td className="px-3 py-2.5 text-white">{modelName(safeTrim(slot.shift.creator_id))}</td>
                    <td className="px-3 py-2.5">{safeTrim(slot.shift.status) || '—'}</td>
                    <td className="px-3 py-2.5">
                      <Pill
                        text={slot.status === 'confirmed' ? 'Confirmed' : slot.status === 'needs_cover' ? 'Needs Cover' : 'Unassigned'}
                        tone={slot.status === 'confirmed' ? 'good' : slot.status === 'needs_cover' ? 'bad' : 'warn'}
                      />
                    </td>
                    <td className="px-3 py-2.5">{slot.extraHours > 0 ? '+' + slot.extraHours + 'h' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Accordion>

      {/* ---------- Time Off & Emergencies ---------- */}
      <Accordion
        id="timeoff"
        title="Time Off & Emergencies"
        subtitle="Approved day-off and emergency-leave records with affected stream counts"
        icon={CalendarX}
        count={timeOff.length}
        lastUpdated={timeOff[0] ? fmtDmY(timeOff[0].date) : ''}
        open={openIds.has('timeoff')}
        onToggle={() => toggle('timeoff')}
      >
        {timeOff.length === 0 ? (
          <EmptyNote text="No time off or emergency leave on record for this member." />
        ) : (
          <div className="space-y-2">
            {timeOff.map((row) => {
              const affected = shifts.filter(
                (shift) =>
                  shift.shift_date === row.date &&
                  assignmentsOf(shift).some((slot) => slot.assignedMemberId === member.id)
              ).length;
              return (
                <div key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111111] px-4 py-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white">{fmtDmY(row.date)}</p>
                    {safeTrim(row.reason) && <p className="mt-0.5 text-xs text-[#888888]">{safeTrim(row.reason)}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill text={row.kind === 'emergency' ? 'Emergency Day Off' : 'Planned Day Off'} tone={row.kind === 'emergency' ? 'bad' : 'warn'} />
                    <Pill text={row.status === 'approved' ? 'Approved' : row.status} tone="good" />
                    <Pill
                      text={affected === 0 ? 'No streams affected' : affected + ' stream' + (affected === 1 ? '' : 's') + ' affected'}
                      tone="neutral"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Accordion>

      {/* ---------- Uploads & Activity Log ---------- */}
      <Accordion
        id="activity"
        title="Uploads & Activity Log"
        subtitle="Timestamped actions and submissions tied to this member across the portals"
        icon={Upload}
        count={activity.length}
        lastUpdated={activityStamp}
        open={openIds.has('activity')}
        onToggle={() => toggle('activity')}
      >
        {activity.length === 0 ? (
          <EmptyNote text="No uploads or activity logged for this member yet." />
        ) : (
          <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
            {activity.map((entry) => (
              <div key={entry.id} className="rounded-xl border border-white/10 bg-[#111111] px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Pill text={entry.kind} tone="accent" />
                  <span className="text-xs text-[#666666]">{fmtStamp(entry.stamp) || '—'}</span>
                </div>
                <p className="mt-2 text-sm leading-relaxed text-white">{entry.detail}</p>
              </div>
            ))}
          </div>
        )}
      </Accordion>

      {/* ---------- Raw Record ---------- */}
      <Accordion
        id="raw"
        title="Raw Record Inspector"
        subtitle="Read-only JSON of this member's stored records — for debugging & snapshot checks"
        icon={TerminalSquare}
        count={rawRecord.relatedShifts.length + rawRecord.timeOff.length + rawRecord.resources.length}
        lastUpdated=""
        open={openIds.has('raw')}
        onToggle={() => toggle('raw')}
      >
        <pre className="max-h-[480px] overflow-auto whitespace-pre-wrap rounded-xl border border-white/10 bg-[#111111] p-4 text-xs leading-relaxed text-[#BBBBBB]">
          {JSON.stringify(rawRecord, null, 2)}
        </pre>
      </Accordion>
    </div>
  );
}
