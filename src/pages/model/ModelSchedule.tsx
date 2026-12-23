import { useCallback, useEffect, useMemo, useState } from 'react';
import { TriangleAlert as AlertTriangle, CalendarDays, CalendarPlus, Check, ChevronLeft, ChevronRight, Clock, Loader as Loader2, UserRound, X } from 'lucide-react';
import { useModelPortal } from '@/components/ModelPortalProvider';
import { SANDBOX_CREATOR_ID } from '@/lib/creatorStore';
import { readTable, subscribe } from '@/lib/snapshotStore';
import { safeObj, safeTrim } from '@/lib/strings';
import {
  STATUS_PILL_CLASS,
  addDays,
  assignmentsOf,
  endOfMonthIso,
  fmtDmY,
  fmtDuration,
  fmtTime,
  isoDate,
  startOfMonthIso,
  startOfWeek,
  viewDays,
  weekStartOfIso,
  type ScheduleRange,
  type ScheduleView,
  type Shift,
  type ShiftStatus,
  type StreamAssignment,
} from '@/lib/schedule';
import {
  loadStreamingPlatforms,
  newId,
  reconcileBookingsWithSchedule,
  requestBookingChange,
  saveBookings,
  sortBookings,
  type BookingChangeRequest,
  type StreamBooking,
} from '@/lib/modelStreaming';
import { loadProfile } from '@/lib/modelSettings';
import { getShortZoneLabel, resolveTimezone } from '@/utils/timezone';
import { computeUtcStamps, localizeStreamTime, type LocalizedStreamTime } from '@/utils/streamTimes';
import BookingSheet, { fmtWindow } from '@/pages/model/streaming/BookingSheet';

/* Stream rows: the unified booking set enriched with the shared
   schedule_shifts assignment data (single source of truth with Admin & Team). */

interface StreamRow {
  booking: StreamBooking;
  date: string;
  start: string;
  end: string;
  status: string;
  assignments: StreamAssignment[];
  extraHours: number;
  isOwn: boolean;
  /* Times localized in the model's own timezone. */
  time: LocalizedStreamTime;
}

const REQUEST_PILL: Record<string, string> = {
  'Cancel Requested': 'border-red-400/30 bg-red-400/10 text-red-300',
  'Reschedule Requested': 'border-amber-400/30 bg-amber-400/10 text-amber-300',
};

const ONBOARDING_BOOKING_NOTE = 'Onboarding weekly schedule';

function statusOf(booking: StreamBooking, shiftStatus: string): string {
  if (booking.status === 'Cancel Requested') return 'Cancel Requested';
  if (booking.status === 'Reschedule Requested') return 'Reschedule Requested';
  if (booking.status === 'Cancelled') return 'Cancelled';
  if (shiftStatus === 'Completed' || shiftStatus === 'Missed') return shiftStatus;
  return 'Scheduled';
}

function buildStreamRows(creatorId: string): StreamRow[] {
  const bookings = reconcileBookingsWithSchedule(creatorId);
  const shifts = readTable<Record<string, unknown>>('schedule_shifts')
    .map((row) => safeObj(row))
    .filter((row) => safeTrim(row.creator_id) === creatorId && safeTrim(row.category) === 'streaming');
  const modelTz = resolveTimezone(loadProfile(creatorId).timezone);

  return bookings.map((booking) => {
    const row =
      shifts.find((r) => safeTrim(r.id) === safeTrim(booking.shift_id)) ??
      shifts.find((r) => safeTrim(r.booking_id) === booking.id) ??
      null;
    const assignments = row ? assignmentsOf({ assignments: row.assignments } as Pick<Shift, 'assignments'>) : [];
    const extraHours = assignments.reduce(
      (sum, slot) => sum + (typeof slot.extraHours === 'number' && slot.extraHours > 0 ? slot.extraHours : 0),
      0
    );
    return {
      booking,
      date: booking.date,
      start: booking.start,
      end: booking.end,
      status: statusOf(booking, safeTrim(row?.status)),
      assignments,
      extraHours,
      isOwn: booking.origin !== 'admin' && safeTrim(booking.note) !== ONBOARDING_BOOKING_NOTE,
      time: localizeStreamTime(booking, modelTz),
    };
  });
}

/* ---------- Calendar picker popover (one click = jump to day, two clicks = From–To) ---------- */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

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
        <p className="text-sm font-semibold text-white">
          {MONTHS[first.getMonth()]} {first.getFullYear()}
        </p>
        <button
          type="button"
          onClick={() => shiftMonth(1)}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-[#111111] text-[#888888] hover:text-white"
        >
          <ChevronRight size={14} />
        </button>
      </div>

      <div className="mt-3 grid grid-cols-7 gap-1 text-center text-[10px] uppercase tracking-wide text-[#666666]">
        {WEEKDAY_LABELS.map((label) => (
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
              className={
                'flex h-9 w-9 items-center justify-center rounded-lg text-xs transition-colors ' +
                (rangeStart === dayIso
                  ? 'bg-[#FF1493] text-white'
                  : !inMonth(day)
                    ? 'text-[#444444]'
                    : dayIso === todayIso
                      ? 'font-semibold text-[#FF1493]'
                      : 'text-white hover:bg-white/10')
              }
            >
              {day.getDate()}
            </button>
          );
        })}
      </div>

      <p className="mt-3 text-[10px] leading-relaxed text-[#666666]">
        Click one date to jump there, or click two dates for a custom From–To range.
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

function StatusPill({ status }: { status: string }) {
  const cls =
    STATUS_PILL_CLASS[status as ShiftStatus] ?? REQUEST_PILL[status] ?? 'border-white/15 bg-white/5 text-[#888888]';
  return <span className={'inline-block rounded-full border px-3 py-1 text-[10px] font-semibold ' + cls}>{status}</span>;
}

function AssignmentBadges({ assignments }: { assignments: StreamAssignment[] }) {
  if (assignments.length === 0) {
    return <span className="text-[10px] text-[#555555]">No team assignments yet</span>;
  }
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      {assignments.map((slot, i) => {
        const covered = slot.status === 'confirmed' && !!slot.assignedMemberId;
        return (
          <span
            key={slot.role + '-' + i}
            className={
              'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ' +
              (covered
                ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                : slot.status === 'needs_cover'
                  ? 'border-red-400/30 bg-red-400/10 text-red-300'
                  : 'border-amber-400/30 bg-amber-400/10 text-amber-300')
            }
          >
            {covered ? <Check size={9} /> : <AlertTriangle size={9} />}
            <UserRound size={9} />
            {slot.role}
            {!covered && ' — Needs Cover'}
          </span>
        );
      })}
    </span>
  );
}

/* ---------- Cancel / reschedule request modal ---------- */

function ChangeRequestModal({
  kind,
  date,
  start,
  end,
  onClose,
  onSubmit,
}: {
  kind: 'cancel' | 'reschedule';
  date: string;
  start: string;
  end: string;
  onClose: () => void;
  onSubmit: (request: BookingChangeRequest) => void;
}) {
  const [reason, setReason] = useState('');
  const [newDate, setNewDate] = useState(date);
  const [newStart, setNewStart] = useState(start);
  const [newEnd, setNewEnd] = useState(end);
  const [error, setError] = useState<string | null>(null);

  const fieldClass =
    'min-h-[52px] w-full rounded-xl border border-white/10 bg-[#111111] px-4 text-base text-white outline-none transition-colors focus:border-[#FF1493] [color-scheme:dark]';

  const submit = () => {
    if (kind === 'reschedule' && (!newDate || newEnd <= newStart)) {
      setError('Pick a valid new date and make sure the end time is after the start time.');
      return;
    }
    onSubmit({
      kind,
      reason: reason.trim(),
      proposed_date: kind === 'reschedule' ? newDate : '',
      proposed_start: kind === 'reschedule' ? newStart : '',
      proposed_end: kind === 'reschedule' ? newEnd : '',
      requested_at: new Date().toISOString(),
    });
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        className="relative max-h-[92vh] w-full overflow-y-auto rounded-3xl border border-white/10 bg-[#0A0A0A] p-6 shadow-2xl sm:max-w-md"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-2xl font-bold text-white">
              {kind === 'cancel' ? 'Request to Cancel' : 'Request to Reschedule'}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-[#888888]">
              {fmtDmY(date)} · {fmtWindow(start, end)} — the agency approves all changes. Nothing moves until an administrator confirms it.
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close"
            className="shrink-0 rounded-xl p-2.5 text-[#888888] transition-colors hover:bg-white/5 hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        <label className="mt-5 block text-base font-semibold text-[#888888]">
          Reason <span className="font-normal text-[#666666]">(optional)</span>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={2}
            placeholder="Short note to help the agency understand"
            className={fieldClass + ' mt-2 min-h-[80px] resize-none py-3.5'}
          />
        </label>

        {kind === 'reschedule' && (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block text-base font-semibold text-[#888888]">
              New Date
              <input type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} className={fieldClass + ' mt-2'} />
            </label>
            <label className="block text-base font-semibold text-[#888888]">
              New Start
              <input type="time" value={newStart} onChange={(e) => setNewStart(e.target.value)} className={fieldClass + ' mt-2'} />
            </label>
            <label className="block text-base font-semibold text-[#888888]">
              New End
              <input type="time" value={newEnd} onChange={(e) => setNewEnd(e.target.value)} className={fieldClass + ' mt-2'} />
            </label>
          </div>
        )}

        {error && <p className="mt-3 text-sm text-red-400">{error}</p>}

        <button
          onClick={submit}
          className="mt-5 flex min-h-[56px] w-full items-center justify-center rounded-xl bg-[#FF1493] px-6 text-base font-semibold text-white transition-opacity hover:opacity-90"
        >
          Send Request to Agency
        </button>
        <button
          onClick={onClose}
          className="mt-3 flex min-h-[48px] w-full items-center justify-center rounded-xl border border-white/10 bg-[#111111] px-6 text-sm font-semibold text-[#888888] transition-colors hover:text-white"
        >
          Keep Booking As Is
        </button>
      </div>
    </div>
  );
}

/* ---------- Page ---------- */

export default function ModelSchedule() {
  const { creatorId } = useModelPortal();
  const effectiveCreatorId = creatorId ?? SANDBOX_CREATOR_ID;

  const [rows, setRows] = useState<StreamRow[]>([]);
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  const [range, setRange] = useState<ScheduleRange>(() => ({
    startIso: isoDate(startOfWeek(new Date())),
    endIso: isoDate(addDays(startOfWeek(new Date()), 6)),
    view: 'week' as ScheduleView,
  }));
  const [pickerOpen, setPickerOpen] = useState(false);

  const [bookingSheet, setBookingSheet] = useState(false);
  const [editTarget, setEditTarget] = useState<StreamBooking | null>(null);
  const [requestTarget, setRequestTarget] = useState<{ row: StreamRow; kind: 'cancel' | 'reschedule' } | null>(null);

  const refresh = useCallback((id: string) => {
    setRows(buildStreamRows(id));
    setPlatforms(loadStreamingPlatforms(id));
  }, []);

  useEffect(() => {
    refresh(effectiveCreatorId);
    setLoading(false);
  }, [effectiveCreatorId, refresh]);

  useEffect(() => {
    return subscribe(() => refresh(effectiveCreatorId));
  }, [effectiveCreatorId, refresh]);

  const days = useMemo(() => viewDays(range), [range]);

  /* Everything below renders in the model's own timezone: rows with UTC
     stamps convert, rows without keep their stored local times. */
  const modelTz = useMemo(
    () => resolveTimezone(loadProfile(effectiveCreatorId).timezone),
    [effectiveCreatorId]
  );

  const inRange = useMemo(
    () =>
      rows
        .map((row) => ({ row, time: localizeStreamTime(row.booking, modelTz) }))
        .filter(({ time }) => time.dayKey >= range.startIso && time.dayKey <= range.endIso)
        .map(({ row, time }) => ({ ...row, time })),
    [rows, modelTz, range.startIso, range.endIso]
  );

  const totalHours = useMemo(() => {
    const minutes = inRange.reduce((sum, row) => sum + row.time.durationMinutes + row.extraHours * 60, 0);
    return Math.round((minutes / 60) * 10) / 10;
  }, [inRange]);

  const coverage = useMemo(() => {
    let covered = 0;
    let needsCover = 0;
    for (const row of inRange) {
      if (row.assignments.length === 0) continue;
      if (row.assignments.every((slot) => slot.status === 'confirmed' && !!slot.assignedMemberId)) covered++;
      else needsCover++;
    }
    return { covered, needsCover };
  }, [inRange]);

  const shiftsByDate = useMemo(() => {
    const map = new Map<string, StreamRow[]>();
    for (const row of inRange) {
      const list = map.get(row.time.dayKey) ?? [];
      list.push(row);
      map.set(row.time.dayKey, list);
    }
    return map;
  }, [inRange]);

  const rosterRows = useMemo(
    () => [...inRange].sort((a, b) => a.time.sortKey.localeCompare(b.time.sortKey)),
    [inRange]
  );

  const isDefaultWeek = range.view === 'week' && range.startIso === isoDate(startOfWeek(new Date()));
  const rangeLabelText =
    range.view === 'day' ? fmtDmY(range.startIso) : fmtDmY(range.startIso) + ' – ' + fmtDmY(range.endIso);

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

  /* Booking goes through the same parent stream flow as Admin: model bookings
     mirror into schedule_shifts where auto-assign + conflict checks run. */
  const handleConfirmBooking = (draft: {
    platforms: string[];
    weekday: string;
    date: string;
    start: string;
    end: string;
    note: string;
  }) => {
    const now = new Date().toISOString();
    /* UTC stamps from the model's own timezone — the model's local entry
       times stay the source of truth for every other viewer. */
    const stamps = computeUtcStamps(draft.date, draft.start, draft.end, modelTz);
    const next: StreamBooking = editTarget
      ? {
          ...editTarget,
          ...draft,
          weekday: draft.weekday || editTarget.weekday,
          startUtc: stamps.startUtc,
          endUtc: stamps.endUtc,
          updated_at: now,
        }
      : {
          id: newId(),
          ...draft,
          status: 'Confirmed',
          origin: 'model',
          request: null,
          shift_id: '',
          startUtc: stamps.startUtc,
          endUtc: stamps.endUtc,
          created_at: now,
          updated_at: now,
        };
    const rest = reconcileBookingsWithSchedule(effectiveCreatorId).filter((b) => b.id !== next.id);
    saveBookings(effectiveCreatorId, sortBookings([...rest, next]));
    refresh(effectiveCreatorId);
    setBookingSheet(false);
    setEditTarget(null);
  };

  const handleSubmitRequest = (request: BookingChangeRequest) => {
    if (!requestTarget) return;
    requestBookingChange(effectiveCreatorId, requestTarget.row.booking, request);
    refresh(effectiveCreatorId);
    setRequestTarget(null);
  };

  const kpis = [
    { label: 'SCHEDULED STREAMS', value: String(inRange.length), subtitle: 'In the selected range' },
    { label: 'TOTAL HOURS', value: totalHours + 'h', subtitle: 'Scheduled + extra hours' },
    {
      label: 'COVERAGE STATUS',
      value: coverage.covered + ' / ' + (coverage.covered + coverage.needsCover),
      subtitle:
        coverage.needsCover > 0
          ? coverage.needsCover + ' stream' + (coverage.needsCover > 1 ? 's' : '') + ' need cover'
          : 'All team slots covered',
    },
  ];

  const pill = (active: boolean) =>
    'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
    (active
      ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
      : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white');

  const ghostBtn =
    'rounded-lg border border-white/10 bg-[#111111] px-3 py-1.5 text-xs text-[#888888] transition-colors hover:border-[#FF1493]/50 hover:text-white';

  if (loading) {
    return (
      <div className="flex min-h-[400px] items-center justify-center rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <Loader2 size={20} className="animate-spin text-[#888888]" />
      </div>
    );
  }

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-white">Schedule</h1>
          <p className="mt-2 text-sm text-[#888888]">
            Your streaming calendar, booked streams &amp; team coverage — dates dd/mm/yyyy.
          </p>
        </div>
        <button
          onClick={() => {
            setEditTarget(null);
            setBookingSheet(true);
          }}
          className="flex items-center gap-2 rounded-lg bg-[#FF1493] px-4 py-2.5 text-sm font-medium text-white transition-opacity hover:opacity-90"
        >
          <CalendarPlus size={15} />
          Book Stream
        </button>
      </div>

      {/* ---------- Range controls ---------- */}
      <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
        <div className="flex flex-wrap items-center justify-end gap-2">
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
              <CalendarPickerPopover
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

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {(
            [
              { key: 'day' as const, label: 'Day' },
              { key: 'week' as const, label: 'Week' },
              { key: 'month' as const, label: 'Month' },
            ] as const
          ).map((option) => (
            <button key={option.key} onClick={() => changeView(option.key)} className={pill(range.view === option.key)}>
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
              {rangeLabelText}
            </span>
            {!isDefaultWeek && (
              <button onClick={goCurrentWeek} className={ghostBtn}>
                Reset to Current Week
              </button>
            )}
          </span>
        </div>
      </div>

      {/* ---------- KPI cards ---------- */}
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
            <p className="text-[11px] tracking-wide text-[#888888]">{kpi.label}</p>
            <p className="mt-3 text-3xl font-semibold text-white">{kpi.value}</p>
            <p className="mt-2 text-xs text-[#666666]">{kpi.subtitle}</p>
          </div>
        ))}
      </div>

      {/* ---------- SHIFT CALENDAR ---------- */}
      <div className="mt-10 rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <div className="border-b border-white/10 px-6 py-4">
          <h2 className="text-lg font-semibold tracking-tight text-white">SHIFT CALENDAR</h2>
          <p className="mt-1 text-xs text-[#888888]">
            {rangeLabelText} · your streams only · all times in {getShortZoneLabel(modelTz)} time
          </p>
        </div>

        <div className="grid grid-cols-1 gap-px bg-white/5 sm:grid-cols-4 lg:grid-cols-7">
          {days.map((day, index) => {
            const dayIso = isoDate(day);
            const dayRows = (shiftsByDate.get(dayIso) ?? []).sort((a, b) => a.start.localeCompare(b.start));
            const isToday = dayIso === isoDate(new Date());
            return (
              <div
                key={dayIso + '-' + index}
                className={
                  'flex min-h-[200px] flex-col bg-[#0A0A0A] ' +
                  (range.view === 'week' && index >= 5 ? 'sm:col-span-2 lg:col-span-1' : '')
                }
              >
                <div className="border-b border-white/10 px-4 py-3">
                  <p className={'text-xs font-medium uppercase tracking-wide ' + (isToday ? 'text-[#FF1493]' : 'text-[#888888]')}>
                    {range.view === 'day' ? fmtDmY(dayIso) : WEEKDAY_LABELS[index % 7]}
                  </p>
                  <p className={'mt-0.5 text-sm font-semibold ' + (isToday ? 'text-[#FF1493]' : 'text-white')}>
                    {day.getDate()}
                  </p>
                </div>

                <div className="flex-1 space-y-2 p-2">
                  {dayRows.length === 0 ? (
                    <div className="flex h-full min-h-[100px] items-center justify-center rounded-xl border border-dashed border-white/5 text-[10px] uppercase tracking-wide text-[#555555]">
                      No streams
                    </div>
                  ) : (
                    dayRows.map((row) => (
                      <button
                        key={row.booking.id}
                        onClick={() => {
                          if (row.isOwn && row.status === 'Scheduled' && !row.booking.request) {
                            setEditTarget(row.booking);
                            setBookingSheet(true);
                          }
                        }}
                        className="w-full rounded-xl border border-[#FF1493]/50 bg-[#FF1493]/10 p-3 text-left transition-colors hover:border-[#FF1493]"
                      >
                        <p className="flex items-center gap-1 text-xs font-semibold text-white">
                          <Clock size={9} />
                          {fmtTime(row.time.start)} – {fmtTime(row.time.end)}
                        </p>
                        <p className="mt-1 truncate text-[10px] text-[#888888]">
                          {row.booking.platforms.join(' · ') || 'Stream'}
                        </p>
                        {row.status !== 'Scheduled' && (
                          <p className="mt-1 text-[10px] font-semibold text-amber-300">{row.status}</p>
                        )}
                      </button>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* ---------- STREAM ROSTER ---------- */}
      <div className="mt-10 rounded-2xl border border-white/10 bg-[#0A0A0A]">
        <div className="border-b border-white/10 px-6 py-4">
          <h2 className="text-lg font-semibold tracking-tight text-white">STREAM ROSTER</h2>
          <p className="mt-1 text-xs text-[#888888]">
            Streams within {rangeLabelText} · team coverage synced live with the Admin &amp; Team portals
          </p>
        </div>

        {rosterRows.length === 0 ? (
          <div className="flex min-h-[160px] items-center justify-center">
            <p className="text-sm text-[#666666]">No streams in this range yet</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase tracking-wide text-[#888888]">
                  <th className="px-6 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Time Window</th>
                  <th className="px-4 py-3 font-medium">Platform(s)</th>
                  <th className="px-4 py-3 font-medium">Duration</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Assigned Team</th>
                  <th className="px-6 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rosterRows.map((row) => {
                  const canEdit = row.isOwn && row.status === 'Scheduled' && !row.booking.request;
                  const canRequest = row.status === 'Scheduled' && !row.booking.request;
                  return (
                    <tr key={row.booking.id} className="border-b border-white/5 text-[#888888] last:border-0 hover:bg-white/[0.03]">
                      <td className="whitespace-nowrap px-6 py-3.5 text-white">{fmtDmY(row.time.dayKey)}</td>
                      <td className="whitespace-nowrap px-4 py-3.5">{fmtWindow(row.time.start, row.time.end)}</td>
                      <td className="px-4 py-3.5">
                        <span className="flex flex-wrap gap-1.5">
                          {row.booking.platforms.length === 0 ? (
                            <span className="text-xs text-[#666666]">Stream</span>
                          ) : (
                            row.booking.platforms.map((platform) => (
                              <span
                                key={row.booking.id + platform}
                                className="rounded-full border border-[#FF1493]/30 bg-[#FF1493]/10 px-2.5 py-0.5 text-[10px] font-semibold text-[#FF1493]"
                              >
                                {platform}
                              </span>
                            ))
                          )}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5">
                        <span className="inline-flex items-center gap-2">
                          {fmtDuration(row.time.durationMinutes)}
                          {row.extraHours > 0 && (
                            <span className="rounded-full border border-white/10 bg-[#111111] px-2 py-0.5 text-[10px] text-[#888888]">
                              +{row.extraHours}h extra
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusPill status={row.status} />
                        {row.booking.request && <p className="mt-1 text-[10px] text-[#666666]">Awaiting agency approval</p>}
                      </td>
                      <td className="px-4 py-3.5">
                        <AssignmentBadges assignments={row.assignments} />
                      </td>
                      <td className="px-6 py-3.5">
                        <span className="flex items-center justify-end gap-2">
                          {canEdit && (
                            <button
                              onClick={() => {
                                setEditTarget(row.booking);
                                setBookingSheet(true);
                              }}
                              className={ghostBtn}
                            >
                              Edit
                            </button>
                          )}
                          {canRequest && (
                            <>
                              <button onClick={() => setRequestTarget({ row, kind: 'reschedule' })} className={ghostBtn}>
                                Request Reschedule
                              </button>
                              <button
                                onClick={() => setRequestTarget({ row, kind: 'cancel' })}
                                className="rounded-lg border border-white/10 bg-[#111111] px-3 py-1.5 text-xs text-[#888888] transition-colors hover:border-red-400/50 hover:text-red-300"
                              >
                                Request Cancel
                              </button>
                            </>
                          )}
                          {!canEdit && !canRequest && <span className="text-xs text-[#666666]">—</span>}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {bookingSheet && (
        <BookingSheet
          platforms={platforms}
          existing={editTarget}
          onClose={() => {
            setBookingSheet(false);
            setEditTarget(null);
          }}
          onConfirm={handleConfirmBooking}
        />
      )}

      {requestTarget && (
        <ChangeRequestModal
          kind={requestTarget.kind}
          date={requestTarget.row.time.dayKey}
          start={requestTarget.row.time.start}
          end={requestTarget.row.time.end}
          onClose={() => setRequestTarget(null)}
          onSubmit={handleSubmitRequest}
        />
      )}
    </div>
  );
}
