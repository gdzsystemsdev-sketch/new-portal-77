import { useEffect, useMemo, useState } from 'react';
import { TriangleAlert as AlertTriangle, CalendarDays, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, Clock, Loader as Loader2, Plus, RotateCcw, ShieldCheck, Trash2, UserRound, X } from 'lucide-react';
import SectionAccordion from '@/components/statistics/SectionAccordion';
import { loadSectionState, saveSectionState } from '@/lib/sectionState';
import { supabase, type Creator } from '@/lib/supabase';
import { subscribe } from '@/lib/snapshotStore';
import { loadShifts, assignmentsOf, type Shift, type StreamAssignment } from '@/lib/schedule';
import { loadTeamRecords, TEAM_ROLES, type TeamOnboardingRecord } from '@/lib/teamOnboarding';
import {
  addTimeOff,
  availableMembersForSlot,
  deleteTimeOff,
  loadRequiredRoles,
  loadTimeOff,
  setAssignmentMember,
  type TimeOffKind,
  type TimeOffRecord,
} from '@/lib/teamAssignments';
import {
  addDays,
  durationMinutes,
  fmtDuration,
  fmtDmY,
  fmtTime,
  endOfMonthIso,
  isoDate,
  rangeLabel,
  startOfMonthIso,
  startOfWeek,
  viewDays,
  weekStartOfIso,
  type ScheduleRange,
  type ScheduleView,
} from '@/lib/schedule';

const ROLE_FILTERS = ['All Roles', ...TEAM_ROLES] as const;

type TeamSectionKey = 'kpis' | 'needsCover' | 'timeOff' | 'calendar' | 'roster';

const TEAM_SECTION_KEY = 'minicookies_schedule_team_sections';

const TEAM_SECTION_DEFAULTS: Record<TeamSectionKey, boolean> = {
  kpis: false,
  needsCover: false,
  timeOff: false,
  calendar: true,
  roster: false,
};

const ASSIGNMENT_PILL: Record<StreamAssignment['status'], string> = {
  confirmed: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  needs_cover: 'border-red-400/30 bg-red-400/10 text-red-300',
  unassigned: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
};

const ASSIGNMENT_LABEL: Record<StreamAssignment['status'], string> = {
  confirmed: 'Confirmed',
  needs_cover: 'Needs Cover',
  unassigned: 'Unassigned',
};

/* Dark-mode month calendar popover (dd/mm/yyyy picker) — same interaction
   pattern as the Model Schedule picker: one click jumps, two clicks set a
   custom From–To range. */
function TeamCalendarPickerPopover({
  anchorDateIso,
  onClose,
  onPickDate,
  onPickRange,
}: {
  anchorDateIso: string;
  onClose: () => void;
  onPickDate: (dateIso: string) => void;
  onPickRange: (startIso: string, endIso: string) => void;
}) {
  const [monthIso, setMonthIso] = useState(anchorDateIso.slice(0, 8) + '01');
  const [rangeStart, setRangeStart] = useState<string | null>(null);

  const [y, m] = monthIso.split('-').map(Number);
  const first = new Date(y || 1970, (m || 1) - 1, 1);
  const gridStart = startOfWeek(first);
  const todayIso = isoDate(new Date());

  const cells = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
  const inMonth = (day: Date) => day.getMonth() === first.getMonth();

  const shiftMonth = (delta: number) => {
    const next = new Date(first.getFullYear(), first.getMonth() + delta, 1);
    setMonthIso(isoDate(next));
  };

  const cellClass = (day: Date) => {
    const dayIso = isoDate(day);
    const selected = rangeStart === dayIso;
    return (
      'flex h-9 w-9 items-center justify-center rounded-lg text-xs transition-colors ' +
      (selected
        ? 'bg-[#FF1493] text-white'
        : !inMonth(day)
          ? 'text-[#444444]'
          : dayIso === todayIso
            ? 'text-[#FF1493] font-semibold'
            : 'text-white hover:bg-white/10')
    );
  };

  const handleDayClick = (day: Date) => {
    const dayIso = isoDate(day);
    if (rangeStart) {
      if (dayIso < rangeStart) onPickRange(dayIso, rangeStart);
      else onPickRange(rangeStart, dayIso);
      setRangeStart(null);
      return;
    }
    setRangeStart(dayIso);
  };

  const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];

  return (
    <div className="absolute right-0 z-40 mt-2 w-[300px] rounded-2xl border border-white/10 bg-[#0A0A0A] p-4 shadow-2xl">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => shiftMonth(-1)}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111111] text-[#888888] hover:text-white"
        >
          <ChevronLeft size={14} />
        </button>
        <p className="text-sm font-semibold text-white">{months[first.getMonth()]} {first.getFullYear()}</p>
        <button
          type="button"
          onClick={() => shiftMonth(1)}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111111] text-[#888888] hover:text-white"
        >
          <ChevronRight size={14} />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[10px] uppercase tracking-wide text-[#666666]">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label) => (
          <span key={label}>{label}</span>
        ))}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((day, i) => {
          const dayIso = isoDate(day);
          return (
            <button
              key={dayIso + '-' + i}
              type="button"
              onClick={() => handleDayClick(day)}
              className={cellClass(day)}
            >
              {day.getDate()}
            </button>
          );
        })}
      </div>

      <p className="mt-3 text-[10px] leading-relaxed text-[#666666]">
        Click one date to jump there, or click two dates for a custom From–To range (dd/mm/yyyy shown in the range label).
      </p>

      <div className="mt-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onPickDate(todayIso)}
          className="rounded-lg border border-white/10 bg-[#111111] px-3 py-1.5 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white"
        >
          Today
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg border border-white/10 bg-[#111111] px-3 py-1.5 text-xs text-[#888888] transition-colors hover:border-white/25 hover:text-white"
        >
          Close
        </button>
      </div>
    </div>
  );
}

/* ---------- Team Schedule (assignment-driven shell) ---------- */

interface CoverTarget {
  shift: Shift;
  assignment: StreamAssignment;
}

export default function TeamScheduleView() {
  const [creators, setCreators] = useState<Creator[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [members, setMembers] = useState<TeamOnboardingRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [range, setRange] = useState<ScheduleRange>(() => ({
    startIso: isoDate(startOfWeek(new Date())),
    endIso: isoDate(addDays(startOfWeek(new Date()), 6)),
    view: 'week',
  }));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [roleKey, setRoleKey] = useState<string>('All Roles');
  const [memberKey, setMemberKey] = useState<string>('all');
  const [coverTarget, setCoverTarget] = useState<CoverTarget | null>(null);
  const [timeOff, setTimeOff] = useState<TimeOffRecord[]>([]);
  const [offMember, setOffMember] = useState('');
  const [offDate, setOffDate] = useState(() => isoDate(new Date()));
  const [offKind, setOffKind] = useState<TimeOffKind>('day_off');
  const [offReason, setOffReason] = useState('');
  const [sections, setSections] = useState<Record<TeamSectionKey, boolean>>(() =>
    loadSectionState(TEAM_SECTION_KEY, TEAM_SECTION_DEFAULTS)
  );

  const toggleSection = (key: TeamSectionKey) =>
    setSections((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      saveSectionState(TEAM_SECTION_KEY, next);
      return next;
    });
  const expandAll = () => {
    const next = Object.fromEntries(
      (Object.keys(TEAM_SECTION_DEFAULTS) as TeamSectionKey[]).map((key) => [key, true])
    ) as Record<TeamSectionKey, boolean>;
    setSections(next);
    saveSectionState(TEAM_SECTION_KEY, next);
  };
  const collapseAll = () => {
    const next = Object.fromEntries(
      (Object.keys(TEAM_SECTION_DEFAULTS) as TeamSectionKey[]).map((key) => [key, false])
    ) as Record<TeamSectionKey, boolean>;
    setSections(next);
    saveSectionState(TEAM_SECTION_KEY, next);
  };

  useEffect(() => {
    let cancelled = false;
    const reload = async () => {
      const [creatorsRes, shiftsRes] = await Promise.all([
        supabase.from('creators').select('*').order('created_at', { ascending: true }),
        loadShifts(),
      ]);
      if (cancelled) return;
      setCreators(creatorsRes.data ?? []);
      setShifts(shiftsRes);
      setMembers(loadTeamRecords().filter((member) => member.status === 'approved'));
      setTimeOff(loadTimeOff());
      setLoading(false);
    };
    reload();
    const unsubscribe = subscribe(reload);
    const onStorage = () => {
      reload();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      cancelled = true;
      unsubscribe();
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const days = useMemo(() => viewDays(range), [range]);
  const dayIsos = useMemo(() => new Set(days.map((day) => isoDate(day))), [days]);

  const approvedMembers = useMemo(
    () => members.filter((member) => member.status === 'approved'),
    [members]
  );

  const memberName = (id: string | null) =>
    id ? approvedMembers.find((member) => member.id === id)?.fullName ?? 'Unknown Member' : '—';

  const memberOffName = (id: string) =>
    members.find((member) => member.id === id)?.fullName ?? 'Unknown Member';

  const creatorName = (id: string) => creators.find((c) => c.id === id)?.display_name ?? 'Unknown Model';

  /* Per-model required roles, read once per shift-set load. A slot shows on
     cards and counts as open only when its role is required for that model
     or a member is actually assigned to it. */
  const requiredByModel = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const creator of creators) map.set(creator.id, loadRequiredRoles(creator.id));
    return map;
  }, [creators, shifts]);

  const roleIsRelevant = (shift: Shift, role: string) => {
    const required = requiredByModel.get(shift.creator_id) ?? [];
    return required.includes(role) || assignmentsOf(shift).some((slot) => slot.role === role && slot.assignedMemberId);
  };

  /* Shifts falling inside the rendered view (calendar grid scope). */
  const rangeShifts = useMemo(
    () => shifts.filter((shift) => dayIsos.has(shift.shift_date)),
    [shifts, dayIsos]
  );

  /* Filters apply to the assignment rows, not the parent shift blocks. */
  const matchesFilters = (assignment: StreamAssignment) => {
    if (roleKey !== 'All Roles' && assignment.role !== roleKey) return false;
    if (memberKey !== 'all' && assignment.assignedMemberId !== memberKey) return false;
    return true;
  };

  const filteredAssignments = useMemo(() => {
    const rows: { shift: Shift; assignment: StreamAssignment }[] = [];
    for (const shift of rangeShifts) {
      for (const assignment of assignmentsOf(shift)) {
        if (!roleIsRelevant(shift, assignment.role)) continue;
        if (matchesFilters(assignment)) rows.push({ shift, assignment });
      }
    }
    return rows;
  }, [rangeShifts, roleKey, memberKey, requiredByModel]);

  /* KPI scope: assigned shift blocks in the range, regardless of filters. */
  const rangeShiftCount = rangeShifts.length;

  const totalMinutes = useMemo(() => {
    let minutes = 0;
    for (const shift of rangeShifts) {
      minutes += durationMinutes(shift);
      for (const assignment of assignmentsOf(shift)) {
        if (typeof assignment.extraHours === 'number' && assignment.extraHours > 0) {
          minutes += assignment.extraHours * 60;
        }
      }
    }
    return minutes;
  }, [rangeShifts]);

  const openSlots = useMemo(
    () =>
      filteredAssignments.filter(
        ({ assignment }) => assignment.status === 'needs_cover' || assignment.status === 'unassigned'
      ).length,
    [filteredAssignments]
  );

  const needsCoverRows = useMemo(
    () => filteredAssignments.filter(({ assignment }) => assignment.status !== 'confirmed'),
    [filteredAssignments]
  );

  const kpis = [
    { label: 'ASSIGNED SHIFTS IN RANGE', value: String(rangeShiftCount), subtitle: 'Scheduled shift blocks' },
    { label: 'TOTAL SCHEDULED HOURS', value: fmtDuration(totalMinutes), subtitle: 'Shift durations + extra hours' },
    { label: 'NEEDS COVER / OPEN SLOTS', value: String(openSlots), subtitle: 'Awaiting team assignment' },
  ];

  const isDefaultWeek = range.view === 'week' && range.startIso === isoDate(startOfWeek(new Date()));

  /* Range navigation — mirrors the Model Schedule controls. */
  const stepRange = (direction: 1 | -1) => {
    setRange((prev) => {
      const [y, m, d] = prev.startIso.split('-').map(Number);
      const start = new Date(y || 1970, (m || 1) - 1, d || 1);
      const step = prev.view === 'day' ? direction : prev.view === 'month' ? 30 * direction : 7 * direction;
      const next = addDays(start, step);
      const nextIso = isoDate(next);
      return {
        view: prev.view,
        startIso: prev.view === 'month' ? nextIso.slice(0, 8) + '01' : nextIso,
        endIso:
          prev.view === 'day'
            ? nextIso
            : prev.view === 'month'
              ? endOfMonthIso(next)
              : isoDate(addDays(next, prev.view === 'custom' ? 0 : 6)),
      };
    });
  };

  const goCurrentWeek = () =>
    setRange({
      view: 'week',
      startIso: isoDate(startOfWeek(new Date())),
      endIso: isoDate(addDays(startOfWeek(new Date()), 6)),
    });

  const changeView = (key: ScheduleView) => {
    setRange((prev) => {
      if (key === 'day') return { view: 'day', startIso: prev.startIso, endIso: prev.startIso };
      if (key === 'month') {
        const [y, m, d] = prev.startIso.split('-').map(Number);
        const anchor = new Date(y || 1970, (m || 1) - 1, d || 1);
        return { view: 'month', startIso: startOfMonthIso(anchor), endIso: endOfMonthIso(anchor) };
      }
      const weekStartIso = weekStartOfIso(prev.startIso);
      return {
        view: 'week',
        startIso: weekStartIso,
        endIso: isoDate(addDays(new Date(weekStartIso + 'T00:00:00'), 6)),
      };
    });
  };

  /* Shifts grouped per calendar day (assignments shown as compact chips). */
  const shiftsByDate = useMemo(() => {
    const map = new Map<string, Shift[]>();
    for (const shift of rangeShifts) {
      const list = map.get(shift.shift_date) ?? [];
      list.push(shift);
      map.set(shift.shift_date, list);
    }
    return map;
  }, [rangeShifts]);

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <Loader2 size={20} className="animate-spin text-[#888888]" />
      </div>
    );
  }

  const expandCollapseBtn =
    'flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs font-medium text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white';

  return (
    <div>
      <div className="mb-4 flex items-center justify-end gap-2">
        <button onClick={expandAll} className={expandCollapseBtn}>
          <ChevronsUpDown size={13} />
          Expand All
        </button>
        <button onClick={collapseAll} className={expandCollapseBtn}>
          <ChevronsDownUp size={13} />
          Collapse All
        </button>
      </div>

      {/* ---------- Filter bar: role pills + team member filter ---------- */}
      <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
        <div className="flex flex-wrap items-center gap-2">
          {ROLE_FILTERS.map((role) => (
            <button
              key={role}
              onClick={() => setRoleKey(role)}
              className={
                'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                (roleKey === role
                  ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                  : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
              }
            >
              {role}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-[10px] uppercase tracking-wide text-[#666666]">Team Member</span>
          <button
            onClick={() => setMemberKey('all')}
            className={
              'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
              (memberKey === 'all'
                ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
            }
          >
            All Members
          </button>
          {approvedMembers.map((member) => (
            <button
              key={member.id}
              onClick={() => setMemberKey(member.id)}
              className={
                'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                (memberKey === member.id
                  ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                  : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
              }
            >
              {member.fullName}
            </button>
          ))}
          {approvedMembers.length === 0 && (
            <span className="text-xs text-[#666666]">No approved team members yet.</span>
          )}
        </div>

        {/* ---------- Range controls (same bar as Model Schedule) ---------- */}
        <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
          <button
            onClick={() => stepRange(-1)}
            className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-[#888888] transition-colors hover:border-white/25 hover:text-white"
          >
            <ChevronLeft size={13} />
            Previous
          </button>
          <button
            onClick={goCurrentWeek}
            className="rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-[#888888] transition-colors hover:border-white/25 hover:text-white"
          >
            Current Week
          </button>
          <button
            onClick={() => stepRange(1)}
            className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-[#888888] transition-colors hover:border-white/25 hover:text-white"
          >
            Next
            <ChevronRight size={13} />
          </button>

          <div className="relative">
            <button
              onClick={() => setPickerOpen((open) => !open)}
              className="flex items-center gap-1.5 rounded-lg border border-[#FF1493]/40 bg-[#FF1493]/10 px-3 py-2 text-xs text-[#FF1493] transition-colors hover:bg-[#FF1493]/20"
            >
              <CalendarDays size={13} />
              Calendar Picker
            </button>
            {pickerOpen && (
              <TeamCalendarPickerPopover
                anchorDateIso={range.startIso}
                onClose={() => setPickerOpen(false)}
                onPickDate={(dateIso) => {
                  setRange({ view: 'day', startIso: dateIso, endIso: dateIso });
                  setPickerOpen(false);
                }}
                onPickRange={(startIso, endIso) => {
                  setRange({ view: 'custom', startIso, endIso });
                  setPickerOpen(false);
                }}
              />
            )}
          </div>
        </div>

        {/* Quick view switcher + dd/mm/yyyy range label + Reset */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {(
            [
              { key: 'day' as const, label: 'Day' },
              { key: 'week' as const, label: 'Week' },
              { key: 'month' as const, label: 'Month' },
            ]
          ).map((option) => (
            <button
              key={option.key}
              onClick={() => changeView(option.key)}
              className={
                'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                (range.view === option.key
                  ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                  : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
              }
            >
              {option.label}
            </button>
          ))}
          {range.view === 'custom' && (
            <span className="rounded-full border border-[#FF1493]/60 bg-[#FF1493]/15 px-4 py-1.5 text-xs text-[#FF1493]">
              Custom Range
            </span>
          )}

          <span className="ml-auto flex items-center gap-2">
            <span className="rounded-full border border-white/10 bg-[#111111] px-4 py-1.5 text-xs text-white">
              {rangeLabel(range)}
            </span>
            {!isDefaultWeek && (
              <button
                onClick={goCurrentWeek}
                className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white"
              >
                <RotateCcw size={12} />
                Clear / Reset to Current Week
              </button>
            )}
          </span>
        </div>
        <p className="mt-3 text-xs text-[#666666]">
          Showing {range.view === 'day' ? 'day' : range.view === 'month' ? 'month' : range.view === 'custom' ? 'custom range' : 'week'}:{' '}
          {rangeLabel(range)} (dd/mm/yyyy)
        </p>
      </div>

      {/* ---------- KPI cards ---------- */}
      <div className="mt-4">
        <SectionAccordion
          title="Summary KPIs"
          subtitle="Assigned shifts, scheduled hours & open slots in the active range."
          summary={rangeShiftCount + ' shifts · ' + fmtDuration(totalMinutes)}
          open={sections.kpis}
          onToggle={() => toggleSection('kpis')}
        >
          <div className="grid gap-4 sm:grid-cols-3">
            {kpis.map((kpi) => (
              <div key={kpi.label} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
                <p className="text-[11px] tracking-wide text-[#888888]">{kpi.label}</p>
                <p className="mt-3 text-3xl font-semibold text-white">{kpi.value}</p>
                <p className="mt-2 text-xs text-[#666666]">{kpi.subtitle}</p>
              </div>
            ))}
          </div>
        </SectionAccordion>
      </div>

      {/* ---------- Queue sections ---------- */}
      <div className="mt-4">
      <SectionAccordion
        title="Needs Cover / Unassigned"
        subtitle={'Shift slots within ' + rangeLabel(range) + ' waiting on a team member.'}
        summary={needsCoverRows.length === 0 ? '0' : '⚠ ' + needsCoverRows.length}
        icon={<AlertTriangle size={16} />}
        open={sections.needsCover}
        onToggle={() => toggleSection('needsCover')}
      >
          {needsCoverRows.length === 0 ? (
            <div className="flex min-h-[120px] items-center justify-center px-6">
              <p className="text-sm text-[#666666]">All scheduled shifts are covered.</p>
            </div>
          ) : (
            <div className="divide-y divide-white/5">
              {needsCoverRows.map(({ shift, assignment }) => {
                const available = availableMembersForSlot(
                  assignment.role,
                  shift.shift_date,
                  shift.start_time,
                  shift.end_time,
                  shift.id
                );
                return (
                  <button
                    key={shift.id + '-' + assignment.role}
                    onClick={() => setCoverTarget({ shift, assignment })}
                    className="flex w-full flex-wrap items-center justify-between gap-3 px-6 py-3 text-left transition-colors hover:bg-white/[0.03]"
                  >
                    <div>
                      <p className="text-sm font-medium text-white">
                        {assignment.role} · {fmtDmY(shift.shift_date)}
                      </p>
                      <p className="mt-0.5 text-xs text-[#888888]">
                        {fmtTime(shift.start_time)} – {fmtTime(shift.end_time)} · {creatorName(shift.creator_id)}
                      </p>
                    </div>
                    <span className={'rounded-full border px-3 py-1 text-[10px] ' + ASSIGNMENT_PILL[assignment.status]}>
                      {ASSIGNMENT_LABEL[assignment.status]}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
      </SectionAccordion>
      </div>

      <div className="mt-4">
      <SectionAccordion
        title="Time Off Requests"
        subtitle="Approved leave blocks auto-assignment for that member on the date — they are skipped and the slot flags Needs Cover."
        summary={timeOff.length + (timeOff.length === 1 ? ' record' : ' records')}
        icon={<ShieldCheck size={16} />}
        open={sections.timeOff}
        onToggle={() => toggleSection('timeOff')}
      >
          <div className="space-y-3 px-6 py-4">
            <div className="flex flex-wrap items-end gap-2">
              <label className="min-w-[150px] flex-1">
                <span className="mb-1 block text-[10px] uppercase tracking-wide text-[#666666]">Member</span>
                <select
                  value={offMember}
                  onChange={(event) => setOffMember(event.target.value)}
                  className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-sm text-white focus:border-[#FF1493]/60 focus:outline-none"
                >
                  <option value="">Select member…</option>
                  {approvedMembers.map((member) => (
                    <option key={member.id} value={member.id}>{member.fullName}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="mb-1 block text-[10px] uppercase tracking-wide text-[#666666]">Date</span>
                <input
                  type="date"
                  value={offDate}
                  onChange={(event) => setOffDate(event.target.value)}
                  className="rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-sm text-white focus:border-[#FF1493]/60 focus:outline-none"
                />
              </label>
              <label>
                <span className="mb-1 block text-[10px] uppercase tracking-wide text-[#666666]">Kind</span>
                <select
                  value={offKind}
                  onChange={(event) => setOffKind(event.target.value as TimeOffKind)}
                  className="rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-sm text-white focus:border-[#FF1493]/60 focus:outline-none"
                >
                  <option value="day_off">Day Off</option>
                  <option value="emergency">Emergency Leave</option>
                </select>
              </label>
              <label className="min-w-[160px] flex-[2]">
                <span className="mb-1 block text-[10px] uppercase tracking-wide text-[#666666]">Reason (optional)</span>
                <input
                  type="text"
                  value={offReason}
                  onChange={(event) => setOffReason(event.target.value)}
                  placeholder="e.g. family trip"
                  className="w-full rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-sm text-white placeholder:text-[#555555] focus:border-[#FF1493]/60 focus:outline-none"
                />
              </label>
              <button
                onClick={() => {
                  if (!offMember || !offDate) return;
                  addTimeOff(offMember, offDate, offKind, offReason);
                  setOffReason('');
                }}
                className="flex items-center gap-1.5 rounded-lg bg-[#FF1493] px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90"
              >
                <Plus size={14} /> Add
              </button>
            </div>
            {timeOff.length === 0 ? (
              <p className="py-3 text-sm text-[#666666]">No approved leave recorded.</p>
            ) : (
              <div className="divide-y divide-white/5">
                {timeOff.map((record) => (
                  <div key={record.id} className="flex items-center justify-between gap-3 py-2">
                    <div>
                      <p className="text-sm font-medium text-white">
                        {memberOffName(record.memberId)} · {fmtDmY(record.date)}
                      </p>
                      <p className="text-xs text-[#888888]">
                        {record.kind === 'emergency' ? 'Emergency Leave' : 'Day Off'}
                        {record.reason ? ' · ' + record.reason : ''}
                      </p>
                    </div>
                    <button
                      onClick={() => deleteTimeOff(record.id)}
                      aria-label="Remove approved leave"
                      className="rounded-lg border border-white/10 bg-[#111111] p-2 text-[#888888] transition-colors hover:border-red-400/50 hover:text-red-300"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
      </SectionAccordion>
      </div>

      {/* ---------- SHIFT CALENDAR ---------- */}
      <div className="mt-4">
      <SectionAccordion
        title="SHIFT CALENDAR"
        subtitle={'Team assignments · ' + rangeLabel(range)}
        summary={rangeShifts.length + ' shifts'}
        open={sections.calendar}
        onToggle={() => toggleSection('calendar')}
      >

        <div className="grid grid-cols-1 gap-px bg-white/5 sm:grid-cols-4 lg:grid-cols-7">
          {days.map((day, index) => {
            const dayIso = isoDate(day);
            const dayShifts = (shiftsByDate.get(dayIso) ?? []).sort((a, b) =>
              a.start_time.localeCompare(b.start_time)
            );
            const isToday = dayIso === isoDate(new Date());
            return (
              <div
                key={dayIso + '-' + index}
                className={
                  'flex min-h-[220px] flex-col bg-[#0A0A0A] ' +
                  (range.view === 'week' && index >= 5 ? 'sm:col-span-2 lg:col-span-1' : '')
                }
              >
                <div className="border-b border-white/10 px-4 py-3">
                  <p className={'text-xs font-medium uppercase tracking-wide ' + (isToday ? 'text-[#FF1493]' : 'text-[#888888]')}>
                    {range.view === 'day'
                      ? fmtDmY(dayIso)
                      : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][index % 7]}
                  </p>
                  <p className={'mt-0.5 text-sm font-semibold ' + (isToday ? 'text-[#FF1493]' : 'text-white')}>
                    {day.getDate()}
                  </p>
                </div>

                <div className="flex-1 space-y-2 p-2">
                  {dayShifts.length === 0 ? (
                    <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/5 text-[#555555]">
                      <span className="text-[10px] uppercase tracking-wide">No shifts</span>
                    </div>
                  ) : (
                    dayShifts.map((shift) => {
                      const shiftAssignments = assignmentsOf(shift).filter(
                        (assignment) => roleIsRelevant(shift, assignment.role) && matchesFilters(assignment)
                      );
                      return (
                        <div key={shift.id} className="w-full rounded-xl border border-white/10 bg-[#111111] p-3 text-left">
                          <p className="truncate text-xs font-semibold text-white">{creatorName(shift.creator_id)}</p>
                          <p className="mt-1 flex items-center gap-1 text-[10px] text-[#888888]">
                            <Clock size={9} />
                            {fmtTime(shift.start_time)} – {fmtTime(shift.end_time)}
                          </p>
                          {shiftAssignments.length > 0 ? (
                            <div className="mt-2 space-y-1">
                              {shiftAssignments.map((assignment, i) => (
                                <p key={assignment.role + '-' + i} className="flex items-center gap-1 truncate text-[10px] text-[#888888]">
                                  <UserRound size={9} />
                                  {assignment.role}: {memberName(assignment.assignedMemberId)}
                                </p>
                              ))}
                            </div>
                          ) : (
                            <p className="mt-2 text-[10px] text-[#555555]">No team assignments</p>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </SectionAccordion>
      </div>

      {/* ---------- SHIFT ROSTER & DUTY LOG ---------- */}
      <div className="mt-4">
      <SectionAccordion
        title="SHIFT ROSTER & DUTY LOG"
        subtitle={'Team assignments within ' + rangeLabel(range)}
        summary={filteredAssignments.length + ' assignments'}
        open={sections.roster}
        onToggle={() => toggleSection('roster')}
      >

        {filteredAssignments.length === 0 ? (
          <div className="flex min-h-[160px] items-center justify-center">
            <p className="text-sm text-[#666666]">No team assignments yet</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase tracking-wide text-[#888888]">
                  <th className="px-6 py-3 font-medium">Member Name</th>
                  <th className="px-4 py-3 font-medium">Role</th>
                  <th className="px-4 py-3 font-medium">Time Window</th>
                  <th className="px-4 py-3 font-medium">Duration</th>
                  <th className="px-4 py-3 font-medium">Linked Model</th>
                  <th className="px-6 py-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredAssignments.map(({ shift, assignment }) => (
                  <tr
                    key={shift.id + '-' + assignment.role + '-' + (assignment.assignedMemberId ?? 'na')}
                    className="border-b border-white/5 text-[#888888] last:border-0 hover:bg-white/[0.03]"
                  >
                    <td className="whitespace-nowrap px-6 py-3.5 text-white">{memberName(assignment.assignedMemberId)}</td>
                    <td className="px-4 py-3.5">
                      <span className="inline-block rounded-full border border-[#FF1493]/30 bg-[#FF1493]/10 px-3 py-1 text-[10px] text-[#FF1493]">
                        {assignment.role}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      {fmtDmY(shift.shift_date)} · {fmtTime(shift.start_time)} – {fmtTime(shift.end_time)}
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="inline-flex items-center gap-2">
                        {fmtDuration(durationMinutes(shift))}
                        {typeof assignment.extraHours === 'number' && assignment.extraHours > 0 && (
                          <span className="rounded-full border border-white/10 bg-[#111111] px-2 py-0.5 text-[10px] text-[#888888]">
                            +{assignment.extraHours}h extra
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-white">{creatorName(shift.creator_id)}</td>
                    <td className="px-6 py-3.5">
                      <span
                        className={
                          'inline-block rounded-full border px-3 py-1 text-[10px] ' + ASSIGNMENT_PILL[assignment.status]
                        }
                      >
                        {ASSIGNMENT_LABEL[assignment.status]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionAccordion>
      </div>

      {/* ---------- 1-click cover picker ---------- */}
      {coverTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setCoverTarget(null)}>
          <div
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#0A0A0A] p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-white">Assign Cover</h3>
                <p className="mt-1 text-xs text-[#888888]">
                  {coverTarget.assignment.role} · {creatorName(coverTarget.shift.creator_id)} ·{' '}
                  {fmtDmY(coverTarget.shift.shift_date)} · {fmtTime(coverTarget.shift.start_time)} –{' '}
                  {fmtTime(coverTarget.shift.end_time)}
                </p>
              </div>
              <button
                onClick={() => setCoverTarget(null)}
                aria-label="Close cover picker"
                className="rounded-lg border border-white/10 bg-[#111111] p-2 text-[#888888] transition-colors hover:text-white"
              >
                <X size={14} />
              </button>
            </div>

            {(() => {
              const available = availableMembersForSlot(
                coverTarget.assignment.role,
                coverTarget.shift.shift_date,
                coverTarget.shift.start_time,
                coverTarget.shift.end_time,
                coverTarget.shift.id
              );
              if (available.length === 0) {
                return (
                  <p className="mt-6 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-300">
                    No available {coverTarget.assignment.role} right now — every matching member is
                    double-booked or on approved leave for this date.
                  </p>
                );
              }
              return (
                <div className="mt-5 space-y-2">
                  <p className="text-[10px] uppercase tracking-wide text-[#666666]">
                    Available {coverTarget.assignment.role}s (not double-booked, not on leave)
                  </p>
                  {available.map((member) => (
                    <button
                      key={member.id}
                      onClick={() => {
                        setAssignmentMember(coverTarget.shift.id, coverTarget.assignment.role, member.id);
                        setCoverTarget(null);
                      }}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#111111] px-4 py-3 text-left transition-colors hover:border-[#FF1493]/60"
                    >
                      <span className="text-sm font-medium text-white">{member.fullName}</span>
                      <span className="rounded-full border border-[#FF1493]/40 bg-[#FF1493]/10 px-3 py-1 text-[10px] text-[#FF1493]">
                        Assign
                      </span>
                    </button>
                  ))}
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
}
