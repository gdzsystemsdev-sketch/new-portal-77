import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, ChevronsDownUp, ChevronsUpDown, ChevronLeft, ChevronRight, Loader as Loader2, Plus, Clock, CalendarPlus, RotateCcw, TriangleAlert as AlertTriangle, X } from 'lucide-react';
import { supabase, type Creator } from '@/lib/supabase';
import { subscribe } from '@/lib/snapshotStore';
import { removeBookingsForShift } from '@/lib/modelStreaming';
import { coverageBadge, ensureShiftAssignments, syncShiftAssignments } from '@/lib/teamAssignments';
import type { CategoryKey } from '@/lib/statistics';
import { loadProfile } from '@/lib/modelSettings';
import { loadBookings } from '@/lib/modelStreaming';
import { ONBOARDING_BOOKING_NOTE, ONBOARDING_VAULT_PLATFORM } from '@/lib/modelOnboarding';
import { loadTeamRecords, type TeamOnboardingRecord } from '@/lib/teamOnboarding';
import { getDefaultTimezone, getShortZoneLabel, resolveTimezone } from '@/utils/timezone';
import { localizeStreamTime, type LocalizedStreamTime } from '@/utils/streamTimes';
import {
  CATEGORY_BLOCK_CLASS,
  CATEGORY_DOT_CLASS,
  CATEGORY_TITLE,
  STATUS_PILL_CLASS,
  assignmentsOf,
  deleteShift,
  durationMinutes,
  fmtDuration,
  fmtDmY,
  insertShift,
  isoDate,
  loadShifts,
  startOfWeek,
  addDays,
  updateShift,
  weekDays,
  type NewShiftInput,
  type Shift,
} from '@/lib/schedule';
import ShiftModal from '@/components/schedule/ShiftModal';
import TeamScheduleView from '@/pages/schedule/TeamScheduleView';
import SectionAccordion from '@/components/statistics/SectionAccordion';
import { loadSectionState, saveSectionState } from '@/lib/sectionState';

function fmtUsdHours(minutes: number): string {
  return Math.round((minutes / 60) * 10) / 10 + 'h';
}

/* ---------- Admin-timezone breakdown (stream/shift cards) ----------
   Times come from UTC stamps stored on the shift/booking when available and
   are rendered with Intl in each viewer's zone. Rows without stamps fall
   back to their stored local fields untouched — no offset math is invented. */

interface ZonedEntry {
  shift: Shift;
  admin: LocalizedStreamTime;
  model: { city: string; time: LocalizedStreamTime };
  team: { city: string; time: LocalizedStreamTime } | null;
  /* Real booked platforms for the platform/channel cell (zero-safe). */
  platformLabel: string;
  /* True when the shift was created through model onboarding. */
  onboarding: boolean;
}

function isOnboardingShift(shift: Shift): boolean {
  return (
    shift.notes.trim() === ONBOARDING_BOOKING_NOTE ||
    shift.platform.trim() === ONBOARDING_VAULT_PLATFORM
  );
}

/* The shift's actual booked platforms. Onboarding mirrors created before
   the platform fix stored a placeholder instead of the real list — those
   resolve from the model's own onboarding bookings, read-only. */
function platformLabelOf(shift: Shift): string {
  const stored = shift.platform.trim();
  if (stored && stored !== ONBOARDING_VAULT_PLATFORM) return stored;
  const booking = loadBookings(shift.creator_id).find(
    (b) => b.note.trim() === ONBOARDING_BOOKING_NOTE && b.date === shift.shift_date
  );
  return (booking?.platforms ?? []).filter(Boolean).join(' · ');
}

function zonedWindow(t: LocalizedStreamTime): string {
  return t.start + '–' + t.end + ' (' + t.date + ')';
}

function zonedEntryOf(shift: Shift, adminTz: string, teamById: Map<string, TeamOnboardingRecord>): ZonedEntry {
  const raw = shift as unknown as Record<string, unknown>;
  const stamp = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const fields = {
    date: shift.shift_date,
    start: shift.start_time,
    end: shift.end_time,
    startUtc: stamp(raw.start_utc) || stamp(raw.startUtc),
    endUtc: stamp(raw.end_utc) || stamp(raw.endUtc),
  };
  const modelTz = resolveTimezone(loadProfile(shift.creator_id).timezone);
  const memberId = assignmentsOf(shift).find((slot) => slot.assignedMemberId)?.assignedMemberId ?? null;
  const member = memberId ? teamById.get(memberId) : undefined;
  return {
    shift,
    admin: localizeStreamTime(fields, adminTz),
    model: { city: getShortZoneLabel(modelTz), time: localizeStreamTime(fields, modelTz) },
    team: member
      ? {
          city: getShortZoneLabel(resolveTimezone(member.timezone)),
          time: localizeStreamTime(fields, resolveTimezone(member.timezone)),
        }
      : null,
    platformLabel: platformLabelOf(shift),
    onboarding: isOnboardingShift(shift),
  };
}

/* Compact "New Onboarding" marker beside platform text. */
function OnboardingBadge() {
  return (
    <span className="inline-flex shrink-0 items-center rounded-full border border-[#FF1493]/40 bg-[#FF1493]/10 px-2 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#FF1493]">
      New Onboarding
    </span>
  );
}

/* The day a shift belongs to in the admin's timezone — UTC-stamped shifts
   can land on a different admin-local day than their stored shift_date. */
function adminDayKey(entry: ZonedEntry): string {
  return entry.admin.dayKey || entry.shift.shift_date;
}

/* Collapsible section keys for the Model tab, persisted in localStorage.
   The Team tab defines its own copy in TeamScheduleView.tsx. */
type ModelSectionKey = 'kpis' | 'calendar' | 'roster';

const MODEL_SECTION_KEY = 'minicookies_schedule_model_sections';

const MODEL_SECTION_DEFAULTS: Record<ModelSectionKey, boolean> = {
  kpis: false,
  calendar: true,
  roster: false,
};

type ScheduleView = 'day' | 'week' | 'month' | 'custom';

interface ScheduleRange {
  startIso: string;
  endIso: string;
  view: ScheduleView;
}

function startOfMonthIso(date: Date): string {
  return isoDate(date).slice(0, 8) + '01';
}

function endOfMonthIso(date: Date): string {
  const y = date.getFullYear();
  const m = date.getMonth();
  const last = new Date(y, m + 1, 0).getDate();
  return (
    y + '-' + String(m + 1).padStart(2, '0') + '-' + String(last).padStart(2, '0')
  );
}

/* A specific ISO date → that date's containing week (Monday start). */
function weekStartOfIso(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const date = new Date(y || 1970, (m || 1) - 1, d || 1);
  return isoDate(startOfWeek(date));
}

/* Days to render for the current view: single day, the 7-day week, or the
   full calendar month (padded to full weeks so the grid stays square). */
function viewDays(range: ScheduleRange): Date[] {
  if (range.view === 'day') {
    const [y, m, d] = range.startIso.split('-').map(Number);
    return [new Date(y || 1970, (m || 1) - 1, d || 1)];
  }
  if (range.view === 'month') {
    const [y, m] = range.startIso.split('-').map(Number);
    const first = new Date(y || 1970, (m || 1) - 1, 1);
    const gridStart = startOfWeek(first);
    const totalDays = 42; // 6 weeks covers any month
    return Array.from({ length: totalDays }, (_, i) => addDays(gridStart, i));
  }
  if (range.view === 'custom') {
    const [ys, ms, ds] = range.startIso.split('-').map(Number);
    const start = new Date(ys || 1970, (ms || 1) - 1, ds || 1);
    const [ye, me, de] = range.endIso.split('-').map(Number);
    const end = new Date(ye || 1970, (me || 1) - 1, de || 1);
    const days: Date[] = [];
    for (let d = start; d <= end && days.length < 62; d = addDays(d, 1)) days.push(d);
    return days;
  }
  const [y, m, d] = range.startIso.split('-').map(Number);
  const start = new Date(y || 1970, (m || 1) - 1, d || 1);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

function rangeLabel(range: ScheduleRange): string {
  if (range.view === 'day') return fmtDmY(range.startIso);
  return fmtDmY(range.startIso) + ' – ' + fmtDmY(range.endIso);
}

function sameWeekAsCurrent(iso: string): boolean {
  return weekStartOfIso(iso) === weekStartOfIso(isoDate(new Date()));
}

/* ---------- Dark-mode month calendar popover (dd/mm/yyyy picker) ---------- */

function CalendarPickerPopover({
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
      if (dayIso < rangeStart) {
        onPickRange(dayIso, rangeStart);
      } else {
        onPickRange(rangeStart, dayIso);
      }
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

/* Coverage badge for a shift's staff assignment (hidden when the agency has
   no approved members for the roles involved). */
function CoverageBadge({ shift }: { shift: Shift }) {
  const badge = coverageBadge(shift as unknown as Record<string, unknown>);
  if (!badge) return null;
  return badge === 'covered' ? (
    <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] text-emerald-300">
      <Check size={9} /> Covered
    </span>
  ) : (
    <span className="mt-1.5 inline-flex items-center gap-1 rounded-full border border-[#FF1493]/40 bg-[#FF1493]/10 px-2 py-0.5 text-[10px] text-[#FF1493]">
      <AlertTriangle size={9} /> Needs Cover
    </span>
  );
}

/* Compact Admin / Model / Team timezone breakdown on a shift card. */
function ZonedBreakdown({ entry }: { entry: ZonedEntry }) {
  const row = 'flex items-center gap-1.5 text-[10px] leading-tight';
  return (
    <div className="mt-1.5 space-y-0.5 rounded-lg border border-white/10 bg-black/40 p-2">
      <p className={row}>
        <span className="w-12 shrink-0 font-semibold text-white">Admin:</span>
        <span className="text-[#888888]">{zonedWindow(entry.admin)}</span>
      </p>
      <p className={row}>
        <span className="w-12 shrink-0 font-semibold text-white">Model:</span>
        <span className="text-[#888888]">({entry.model.city}) {zonedWindow(entry.model.time)}</span>
      </p>
      {entry.team && (
        <p className={row}>
          <span className="w-12 shrink-0 font-semibold text-white">Team:</span>
          <span className="text-[#888888]">({entry.team.city}) {zonedWindow(entry.team.time)}</span>
        </p>
      )}
    </div>
  );
}

function ModelScheduleView() {
  const [creators, setCreators] = useState<Creator[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [range, setRange] = useState<ScheduleRange>(() => ({
    startIso: isoDate(startOfWeek(new Date())),
    endIso: isoDate(addDays(startOfWeek(new Date()), 6)),
    view: 'week',
  }));
  const [pickerOpen, setPickerOpen] = useState(false);
  const [modelKey, setModelKey] = useState('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [modalDate, setModalDate] = useState(() => isoDate(new Date()));
  const [editTarget, setEditTarget] = useState<Shift | null>(null);
  const [sections, setSections] = useState<Record<ModelSectionKey, boolean>>(() =>
    loadSectionState(MODEL_SECTION_KEY, MODEL_SECTION_DEFAULTS)
  );

  const toggleSection = (key: ModelSectionKey) =>
    setSections((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      saveSectionState(MODEL_SECTION_KEY, next);
      return next;
    });
  const expandAll = () => {
    const next = Object.fromEntries(
      (Object.keys(MODEL_SECTION_DEFAULTS) as ModelSectionKey[]).map((key) => [key, true])
    ) as Record<ModelSectionKey, boolean>;
    setSections(next);
    saveSectionState(MODEL_SECTION_KEY, next);
  };
  const collapseAll = () => {
    const next = Object.fromEntries(
      (Object.keys(MODEL_SECTION_DEFAULTS) as ModelSectionKey[]).map((key) => [key, false])
    ) as Record<ModelSectionKey, boolean>;
    setSections(next);
    saveSectionState(MODEL_SECTION_KEY, next);
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [creatorsRes, shiftsRes] = await Promise.all([
        supabase.from('creators').select('*').order('created_at', { ascending: true }),
        loadShifts(),
      ]);
      if (cancelled) return;
      setCreators(creatorsRes.data ?? []);
      setShifts(shiftsRes);
      setLoadError(false);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* Live two-way sync: when a model books, edits, or cancels a stream in the
     Model Portal, the shared table changes and this reloads immediately. */
  useEffect(() => {
    let cancelled = false;
    return subscribe(() => {
      (async () => {
        const [creatorsRes, shiftsRes] = await Promise.all([
          supabase.from('creators').select('*').order('created_at', { ascending: true }),
          loadShifts(),
        ]);
        if (cancelled) return;
        setCreators(creatorsRes.data ?? []);
        setShifts(shiftsRes);
        setLoadError(false);
        setLoading(false);
      })();
    });
  }, []);

  const days = useMemo(() => viewDays(range), [range]);
  const rangeStartIso = range.startIso;
  const rangeEndIso = range.endIso;

  const adminTz = useMemo(() => getDefaultTimezone(), []);
  const teamById = useMemo(() => new Map(loadTeamRecords().map((m) => [m.id, m])), [shifts]);

  const filteredShifts = useMemo(
    () => (modelKey === 'all' ? shifts : shifts.filter((s) => s.creator_id === modelKey)),
    [shifts, modelKey]
  );

  /* Every shift rendered through the timezone utility: grouped and shown in
     the admin's timezone, with per-person breakdowns on each card. */
  const entries = useMemo(
    () => filteredShifts.map((s) => zonedEntryOf(s, adminTz, teamById)),
    [filteredShifts, adminTz, teamById]
  );

  const weekShifts = useMemo(
    () =>
      entries
        .filter((e) => {
          const dayKey = adminDayKey(e);
          return dayKey >= rangeStartIso && dayKey <= rangeEndIso;
        })
        .sort((a, b) => a.admin.sortKey.localeCompare(b.admin.sortKey)),
    [entries, rangeStartIso, rangeEndIso]
  );

  const bookedMinutes = useMemo(
    () => weekShifts.reduce((sum, entry) => sum + entry.admin.durationMinutes, 0),
    [weekShifts]
  );

  const coverageGaps = useMemo(() => {
    const activeCount = modelKey === 'all' ? creators.length : 1;
    if (activeCount === 0) return 0;
    const rangeDayIsos = new Set(days.map((day) => isoDate(day)));
    let gaps = 0;
    for (const dayIso of rangeDayIsos) {
      const dayEntries = weekShifts.filter((e) => adminDayKey(e) === dayIso);
      const bookedCreators = new Set(dayEntries.map((e) => e.shift.creator_id));
      let missing = 0;
      for (const creator of creators) {
        if (modelKey !== 'all' && creator.id !== modelKey) continue;
        if (!bookedCreators.has(creator.id)) missing++;
      }
      if (modelKey !== 'all') missing = dayEntries.length === 0 ? 1 : 0;
      if (missing > 0) gaps += missing;
    }
    return gaps;
  }, [days, weekShifts, creators, modelKey]);

  const entriesByDate = useMemo(() => {
    const map = new Map<string, ZonedEntry[]>();
    for (const entry of entries) {
      const key = adminDayKey(entry);
      const list = map.get(key) ?? [];
      list.push(entry);
      map.set(key, list);
    }
    return map;
  }, [entries]);

  const creatorName = (id: string) => creators.find((c) => c.id === id)?.display_name ?? 'Unknown';

  const openCreate = (dateIso: string) => {
    setEditTarget(null);
    setModalDate(dateIso);
    setModalOpen(true);
  };

  const openEdit = (shift: Shift) => {
    setEditTarget(shift);
    setModalDate(shift.shift_date);
    setModalOpen(true);
  };

  const handleCreate = async (input: NewShiftInput) => {
    const saved = await insertShift(input);
    if (!saved) return false;
    syncShiftAssignments(saved as unknown as Record<string, unknown>);
    setShifts((prev) => [...prev, saved].sort((a, b) => a.shift_date.localeCompare(b.shift_date) || a.start_time.localeCompare(b.start_time)));
    return true;
  };

  const handleUpdate = async (id: string, patch: Partial<NewShiftInput>) => {
    const saved = await updateShift(id, patch);
    if (!saved) return false;
    syncShiftAssignments(saved as unknown as Record<string, unknown>);
    setShifts((prev) =>
      prev
        .map((s) => (s.id === id ? saved : s))
        .sort((a, b) => a.shift_date.localeCompare(b.shift_date) || a.start_time.localeCompare(b.start_time))
    );
    return true;
  };

  const handleDelete = async (id: string) => {
    // Keep the model's own booking list in step when the removed shift was a
    // mirror of a model-booked stream.
    removeBookingsForShift(id);
    const ok = await deleteShift(id);
    if (ok) {
      setShifts((prev) => prev.filter((s) => s.id !== id));
      ensureShiftAssignments();
    }
  };

  /* Duty log filtered to the active range too. */
  const tableRows = useMemo(
    () => [...weekShifts].sort((a, b) => b.admin.sortKey.localeCompare(a.admin.sortKey)),
    [weekShifts]
  );

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <Loader2 size={20} className="animate-spin text-[#888888]" />
      </div>
    );
  }

  const kpis = [
    { label: 'SCHEDULED SHIFTS IN RANGE', value: String(weekShifts.length), subtitle: 'Assigned shift blocks' },
    { label: 'TOTAL BOOKED HOURS', value: fmtUsdHours(bookedMinutes), subtitle: 'Across active roster' },
    { label: 'COVERAGE GAPS / UNBOOKED', value: String(coverageGaps), subtitle: 'Open slots flagged' },
  ];

  const isDefaultWeek = range.view === 'week' && range.startIso === isoDate(startOfWeek(new Date()));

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
        <button
          onClick={() => openCreate(isoDate(new Date()))}
          className="flex items-center gap-2 rounded-lg bg-[#FF1493] px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        >
          <Plus size={15} />
          Book / Assign Shift
        </button>
      </div>

      {loadError && (
        <div className="mb-6 rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-3 text-sm text-red-300">
          Could not load the schedule. Please refresh the page.
        </div>
      )}

      <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setModelKey('all')}
              className={
                'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                (modelKey === 'all'
                  ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                  : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
              }
            >
              All Models
            </button>
            {creators.map((creator) => (
              <button
                key={creator.id}
                onClick={() => setModelKey(creator.id)}
                className={
                  'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                  (modelKey === creator.id
                    ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                    : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
                }
              >
                {creator.display_name}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() =>
                setRange((prev) => {
                  const [y, m, d] = prev.startIso.split('-').map(Number);
                  const start = new Date(y || 1970, (m || 1) - 1, d || 1);
                  const step = prev.view === 'day' ? -1 : prev.view === 'month' ? -30 : -7;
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
                })
              }
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-[#888888] transition-colors hover:border-white/25 hover:text-white"
            >
              <ChevronLeft size={13} />
              Previous
            </button>
            <button
              onClick={() =>
                setRange({
                  view: 'week',
                  startIso: isoDate(startOfWeek(new Date())),
                  endIso: isoDate(addDays(startOfWeek(new Date()), 6)),
                })
              }
              className="rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-[#888888] transition-colors hover:border-white/25 hover:text-white"
            >
              Current Week
            </button>
            <button
              onClick={() =>
                setRange((prev) => {
                  const [y, m, d] = prev.startIso.split('-').map(Number);
                  const start = new Date(y || 1970, (m || 1) - 1, d || 1);
                  const step = prev.view === 'day' ? 1 : prev.view === 'month' ? 30 : 7;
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
                })
              }
              className="flex items-center gap-1 rounded-lg border border-white/10 bg-[#111111] px-3 py-2 text-xs text-[#888888] transition-colors hover:border-white/25 hover:text-white"
            >
              Next
              <ChevronRight size={13} />
            </button>

            {/* Dark-mode calendar picker: jump to any date or pick a custom From–To range */}
            <div className="relative">
              <button
                onClick={() => setPickerOpen((open) => !open)}
                className="flex items-center gap-1.5 rounded-lg border border-[#FF1493]/40 bg-[#FF1493]/10 px-3 py-2 text-xs text-[#FF1493] transition-colors hover:bg-[#FF1493]/20"
              >
                <CalendarDays size={13} />
                Calendar Picker
              </button>
              {pickerOpen && (
                <CalendarPickerPopover
                  anchorDateIso={range.startIso}
                  onClose={() => setPickerOpen(false)}
                  onPickDate={(dateIso) => {
                    setRange({
                      view: 'day',
                      startIso: dateIso,
                      endIso: dateIso,
                    });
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
        </div>

        {/* Quick view switcher + dd/mm/yyyy range label + Clear/Reset */}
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
              onClick={() =>
                setRange((prev) => {
                  if (option.key === 'day') {
                    return { view: 'day', startIso: prev.startIso, endIso: prev.startIso };
                  }
                  if (option.key === 'month') {
                    const [y, m, d] = prev.startIso.split('-').map(Number);
                    const anchor = new Date(y || 1970, (m || 1) - 1, d || 1);
                    return {
                      view: 'month',
                      startIso: startOfMonthIso(anchor),
                      endIso: endOfMonthIso(anchor),
                    };
                  }
                  const weekStartIso = weekStartOfIso(prev.startIso);
                  return {
                    view: 'week',
                    startIso: weekStartIso,
                    endIso: isoDate(addDays(new Date(weekStartIso + 'T00:00:00'), 6)),
                  };
                })
              }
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
                onClick={() =>
                  setRange({
                    view: 'week',
                    startIso: isoDate(startOfWeek(new Date())),
                    endIso: isoDate(addDays(startOfWeek(new Date()), 6)),
                  })
                }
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
          {rangeLabel(range)} (dd/mm/yyyy) · all times in {getShortZoneLabel(adminTz)} time
        </p>
      </div>

      <div className="mt-6">
        <SectionAccordion
          title="Summary KPIs"
          subtitle="Scheduled shifts, booked hours & coverage gaps in the active range."
          summary={weekShifts.length + ' shifts · ' + fmtUsdHours(bookedMinutes)}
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

      <div className="mt-4">
      <SectionAccordion
        title="SHIFT CALENDAR"
        subtitle={
          (modelKey === 'all' ? 'All Models' : creatorName(modelKey)) +
          ' · ' + rangeLabel(range) + ' · click an empty slot to book, a shift to edit'
        }
        summary={weekShifts.length + ' shifts'}
        open={sections.calendar}
        onToggle={() => toggleSection('calendar')}
      >

        <div className="grid grid-cols-1 gap-px bg-white/5 sm:grid-cols-4 lg:grid-cols-7">
          {days.map((day, index) => {
            const dayIso = isoDate(day);
            const dayEntries = (entriesByDate.get(dayIso) ?? []).sort((a, b) =>
              a.admin.sortKey.localeCompare(b.admin.sortKey)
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
                <button
                  onClick={() => openCreate(dayIso)}
                  className="group flex items-center justify-between border-b border-white/10 px-4 py-3 text-left transition-colors hover:bg-white/[0.03]"
                >
                  <div>
                    <p className={'text-xs font-medium uppercase tracking-wide ' + (isToday ? 'text-[#FF1493]' : 'text-[#888888]')}>
                      {range.view === 'day'
                        ? fmtDmY(dayIso)
                        : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][index % 7]}
                    </p>
                    <p className={'mt-0.5 text-sm font-semibold ' + (isToday ? 'text-[#FF1493]' : 'text-white')}>
                      {day.getDate()}
                    </p>
                  </div>
                  <CalendarPlus size={14} className="text-[#666666] transition-colors group-hover:text-[#FF1493]" />
                </button>

                <div className="flex-1 space-y-2 p-2">
                  {dayEntries.length === 0 ? (
                    <button
                      onClick={() => openCreate(dayIso)}
                      className="flex h-full min-h-[120px] w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-white/5 text-[#555555] transition-colors hover:border-[#FF1493]/40 hover:text-[#888888]"
                    >
                      <Plus size={14} />
                      <span className="text-[10px] uppercase tracking-wide">Book shift</span>
                    </button>
                  ) : (
                    dayEntries.map((entry) => (
                      <button
                        key={entry.shift.id}
                        onClick={() => openEdit(entry.shift)}
                        className={
                          'w-full rounded-xl border p-3 text-left transition-colors ' + CATEGORY_BLOCK_CLASS[entry.shift.category]
                        }
                      >
                        <p className="truncate text-xs font-semibold text-white">
                          {creatorName(entry.shift.creator_id)}
                        </p>
                        <p className="mt-1 flex items-center gap-1 text-[10px] text-[#888888]">
                          <Clock size={9} />
                          {entry.admin.start} – {entry.admin.end}
                        </p>
                        <p className="mt-1.5 flex items-center gap-1 truncate text-[10px] text-[#888888]">
                          <span className={'h-1.5 w-1.5 shrink-0 rounded-full ' + CATEGORY_DOT_CLASS[entry.shift.category]} />
                          {entry.platformLabel || '—'}
                        </p>
                        {entry.onboarding && (
                          <p className="mt-1"><OnboardingBadge /></p>
                        )}
                        <ZonedBreakdown entry={entry} />
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </SectionAccordion>
      </div>

      <div className="mt-4">
      <SectionAccordion
        title="SHIFT ROSTER & DUTY LOG"
        subtitle={
          (modelKey === 'all' ? 'All Models' : creatorName(modelKey)) +
          ' · shifts within ' + rangeLabel(range)
        }
        summary={tableRows.length + ' shifts'}
        open={sections.roster}
        onToggle={() => toggleSection('roster')}
      >

        {tableRows.length === 0 ? (
          <div className="flex min-h-[160px] items-center justify-center">
            <p className="text-sm text-[#666666]">No shifts scheduled yet</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase tracking-wide text-[#888888]">
                  <th className="px-6 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Model</th>
                  <th className="px-4 py-3 font-medium">Time Window</th>
                  <th className="px-4 py-3 font-medium">Duration</th>
                  <th className="px-4 py-3 font-medium">Platform / Channel</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-6 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map((entry) => (
                  <tr key={entry.shift.id} className="border-b border-white/5 text-[#888888] last:border-0 hover:bg-white/[0.03]">
                    <td className="whitespace-nowrap px-6 py-3.5 text-white">{entry.admin.date || fmtDmY(entry.shift.shift_date)}</td>
                    <td className="px-4 py-3.5 text-white">{creatorName(entry.shift.creator_id)}</td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      {entry.admin.start} – {entry.admin.end}
                    </td>
                    <td className="px-4 py-3.5">{fmtDuration(entry.admin.durationMinutes)}</td>
                    <td className="px-4 py-3.5">
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="flex items-center gap-2">
                          <span className={'h-1.5 w-1.5 shrink-0 rounded-full ' + CATEGORY_DOT_CLASS[entry.shift.category]} />
                          <span className="text-white">{entry.platformLabel || '—'}</span>
                          <span className="text-xs">{CATEGORY_TITLE[entry.shift.category]}</span>
                        </span>
                        {entry.onboarding && <OnboardingBadge />}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={
                          'inline-block rounded-full border px-3 py-1 text-[10px] ' + STATUS_PILL_CLASS[entry.shift.status]
                        }
                      >
                        {entry.shift.status}
                      </span>
                      <CoverageBadge shift={entry.shift} />
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      <button
                        onClick={() => openEdit(entry.shift)}
                        className="rounded-lg border border-white/10 bg-[#111111] px-3 py-1.5 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white"
                      >
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionAccordion>
      </div>

      {modalOpen && creators.length > 0 && (
        <ShiftModal
          open
          creators={creators}
          date={modalDate}
          existing={editTarget}
          onClose={() => setModalOpen(false)}
          onCreate={handleCreate}
          onUpdate={handleUpdate}
          onDelete={handleDelete}
        />
      )}
    </div>
  );
}

/* ---------- Top-level view switcher (Model | Team), styled after Payouts ---------- */

type ScheduleTab = 'model' | 'team';

export default function Schedule() {
  const [tab, setTab] = useState<ScheduleTab>('model');

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">Schedule &amp; Calendar</h1>
          <p className="mt-2 text-sm text-[#888888]">Everything happening across the agency, week by week.</p>
        </div>
      </div>

      <div className="mb-6 flex flex-wrap gap-2">
        <button
          onClick={() => setTab('model')}
          className={
            'rounded-full border px-5 py-2 text-xs transition-colors ' +
            (tab === 'model'
              ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
              : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
          }
        >
          Model Schedule
        </button>
        <button
          onClick={() => setTab('team')}
          className={
            'rounded-full border px-5 py-2 text-xs transition-colors ' +
            (tab === 'team'
              ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
              : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
          }
        >
          Team Schedule
        </button>
      </div>

      {tab === 'team' ? <TeamScheduleView /> : <ModelScheduleView />}
    </div>
  );
}
