import { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import { ddMmYyyyToIso, isoToDdMmYyyy } from '@/lib/payouts';

/* ISO yyyy-mm-dd bounds, inclusive on both ends. */
export interface PayoutDateRange {
  start: string;
  end: string;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const CALENDAR_DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

export function thisWeekRange(): PayoutDateRange {
  const now = new Date();
  const start = new Date(now);
  const day = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - day);
  return { start: isoDate(start), end: isoDate(now) };
}

export function thisMonthRange(): PayoutDateRange {
  const now = new Date();
  return { start: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), end: isoDate(now) };
}

function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseIso(value: string): Date | null {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function fmtRangeLabel(range: PayoutDateRange | null): string {
  if (!range) return 'All Time';
  if (range.start === range.end) return isoToDdMmYyyy(range.start);
  return isoToDdMmYyyy(range.start) + ' – ' + isoToDdMmYyyy(range.end);
}

/* Same single-popover calendar as the model's Earnings by Platform view:
   strict dd/mm/yyyy range picking with pink endpoint/range highlights. */
function RangeCalendarPopover({
  initialFrom,
  initialTo,
  onApply,
  onPreset,
}: {
  initialFrom: string | null;
  initialTo: string | null;
  onApply: (start: string | null, end: string | null) => void;
  onPreset: (preset: 'week' | 'month' | 'all') => void;
}) {
  const base = parseIso(initialFrom ?? initialTo ?? '') ?? new Date();
  const [month, setMonth] = useState(base.getMonth());
  const [year, setYear] = useState(base.getFullYear());
  const [from, setFrom] = useState(initialFrom ? isoToDdMmYyyy(initialFrom) : '');
  const [to, setTo] = useState(initialTo ? isoToDdMmYyyy(initialTo) : '');

  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const cells: Array<number | null> = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const isoAt = (day: number) => `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const ddmmyyyyAt = (day: number) => isoToDdMmYyyy(isoAt(day));

  const pickDay = (day: number) => {
    const picked = ddmmyyyyAt(day);
    if (!from || (from && to)) {
      setFrom(picked);
      setTo('');
    } else if (ddMmYyyyToIso(picked) < ddMmYyyyToIso(from)) {
      setTo(from);
      setFrom(picked);
    } else {
      setTo(picked);
    }
  };

  const inSelectedSpan = (day: number) => {
    if (!from || !to) return false;
    const iso = isoAt(day);
    return iso >= ddMmYyyyToIso(from) && iso <= ddMmYyyyToIso(to);
  };

  const shiftMonth = (delta: number) => {
    const next = new Date(year, month + delta, 1);
    setMonth(next.getMonth());
    setYear(next.getFullYear());
  };

  return (
    <div className="absolute left-0 top-full z-30 mt-2 w-[320px] rounded-2xl border border-white/10 bg-[#111111] p-4 shadow-2xl shadow-black/60 sm:w-[360px]">
      <div className="flex items-center justify-between">
        <button onClick={() => shiftMonth(-1)} className="flex h-10 w-10 items-center justify-center rounded-xl text-[#888888] hover:bg-black/40 hover:text-white" aria-label="Previous month"><ChevronLeft size={18} /></button>
        <p className="text-sm font-bold text-white">{MONTHS[month]} {year}</p>
        <button onClick={() => shiftMonth(1)} className="flex h-10 w-10 items-center justify-center rounded-xl text-[#888888] hover:bg-black/40 hover:text-white" aria-label="Next month"><ChevronRight size={18} /></button>
      </div>
      <div className="mt-3 grid grid-cols-7 gap-1 text-center">
        {CALENDAR_DAYS.map((day) => (
          <span key={day} className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#666666]">{day}</span>
        ))}
        {cells.map((day, index) =>
          day === null ? (
            <span key={`empty-${index}`} />
          ) : (
            <button
              key={day}
              onClick={() => pickDay(day)}
              className={`h-9 rounded-lg text-sm font-semibold transition-colors ${
                from === ddmmyyyyAt(day) || to === ddmmyyyyAt(day)
                  ? 'bg-[#FF1493] text-black'
                  : inSelectedSpan(day)
                    ? 'bg-[#FF1493]/15 text-[#FF1493]'
                    : 'text-white hover:bg-black/40'
              }`}
            >
              {day}
            </button>
          )
        )}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#888888]">From</p>
          <p className="mt-1 min-h-[44px] rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm font-bold text-white">{from || 'dd/mm/yyyy'}</p>
        </div>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#888888]">To</p>
          <p className="mt-1 min-h-[44px] rounded-xl border border-white/10 bg-black/40 px-3 py-2.5 text-sm font-bold text-white">{to || 'dd/mm/yyyy'}</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button onClick={() => onPreset('week')} className="min-h-[44px] rounded-xl border border-white/10 bg-black/40 text-xs font-semibold text-[#888888] hover:text-white">This Week</button>
        <button onClick={() => onPreset('month')} className="min-h-[44px] rounded-xl border border-white/10 bg-black/40 text-xs font-semibold text-[#888888] hover:text-white">This Month</button>
        <button onClick={() => onPreset('all')} className="min-h-[44px] rounded-xl border border-white/10 bg-black/40 text-xs font-semibold text-[#888888] hover:text-white">All Time</button>
        <button onClick={() => { setFrom(''); setTo(''); onApply(null, null); }} className="min-h-[44px] rounded-xl border border-white/10 bg-black/40 text-xs font-semibold text-[#888888] hover:text-white">Clear</button>
      </div>
      <button
        onClick={() => onApply(ddMmYyyyToIso(from), ddMmYyyyToIso(to))}
        disabled={!from || !to}
        className="mt-3 flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#FF1493] text-sm font-bold text-black transition-opacity hover:opacity-90 disabled:opacity-40"
      >
        Apply Range
      </button>
    </div>
  );
}

export default function DateRangeFilter({
  range,
  onRangeChange,
}: {
  range: PayoutDateRange | null;
  onRangeChange: (range: PayoutDateRange | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  const active = Boolean(range?.start && range?.end);

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((prev) => !prev)}
        className={`flex min-h-[48px] items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors ${
          active
            ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
            : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white'
        }`}
      >
        <Calendar size={17} />
        {fmtRangeLabel(range)}
      </button>
      {open && (
        <RangeCalendarPopover
          initialFrom={range?.start ?? null}
          initialTo={range?.end ?? null}
          onApply={(start, end) => {
            onRangeChange(start && end ? { start, end } : null);
            setOpen(false);
          }}
          onPreset={(preset) => {
            if (preset === 'all') {
              onRangeChange(null);
            } else {
              onRangeChange(preset === 'week' ? thisWeekRange() : thisMonthRange());
            }
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}
