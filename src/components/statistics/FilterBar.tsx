import { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  CATEGORIES,
  platformsForCategory,
  type CategoryKey,
  type PlatformConfig,
} from '@/lib/statistics';
import type { Creator } from '@/lib/supabase';
import { safeTrim } from '@/lib/strings';
import { ddMmYyyyToIso, isoToDdMmYyyy } from '@/lib/payouts';

export type PeriodPill = 'week' | 'last7' | 'month' | 'last30' | 'all';

interface FilterBarProps {
  range: { start: string; end: string } | null;
  onRangeChange: (range: { start: string; end: string } | null) => void;
  selectedPlatforms: string[];
  onTogglePlatform: (platform: string) => void;
  onClearPlatforms: () => void;
  platformConfig: PlatformConfig;
  models: Creator[];
  selectedModel: string;
  onModelChange: (model: string) => void;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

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

function startOfWeek(date: Date): Date {
  const next = new Date(date);
  const day = (next.getDay() + 6) % 7;
  next.setDate(next.getDate() - day);
  return next;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function fmtRangeLabel(start: string | null, end: string | null): string {
  if (start && end) return isoToDdMmYyyy(start) + ' – ' + isoToDdMmYyyy(end);
  if (start) return 'From ' + isoToDdMmYyyy(start);
  if (end) return 'Until ' + isoToDdMmYyyy(end);
  return 'Any date';
}

const CALENDAR_DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/* Same single-popover calendar as the model's Earnings by Platform view:
   strict dd/mm/yyyy range picking with pink endpoint/range highlights. */
function RangeCalendarPopover({
  initialFrom,
  initialTo,
  onApply,
  onPreset,
}: {
  initialFrom: string | null; // ISO yyyy-mm-dd
  initialTo: string | null; // ISO yyyy-mm-dd
  onApply: (start: string | null, end: string | null) => void;
  onPreset: (preset: 'week' | 'last7' | 'month' | 'last30' | 'all') => void;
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
        <button onClick={() => onPreset('last7')} className="min-h-[44px] rounded-xl border border-white/10 bg-black/40 text-xs font-semibold text-[#888888] hover:text-white">Last 7 Days</button>
        <button onClick={() => onPreset('month')} className="min-h-[44px] rounded-xl border border-white/10 bg-black/40 text-xs font-semibold text-[#888888] hover:text-white">This Month</button>
        <button onClick={() => onPreset('last30')} className="min-h-[44px] rounded-xl border border-white/10 bg-black/40 text-xs font-semibold text-[#888888] hover:text-white">Last 30 Days</button>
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

function RangePicker({
  start,
  end,
  onApply,
  onPreset,
}: {
  start: string | null;
  end: string | null;
  onApply: (start: string | null, end: string | null) => void;
  onPreset: (preset: 'week' | 'last7' | 'month' | 'last30' | 'all') => void;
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

  const active = Boolean(start && end);
  const rangeLabel = active
    ? start === end
      ? isoToDdMmYyyy(start!)
      : isoToDdMmYyyy(start!) + ' – ' + isoToDdMmYyyy(end!)
    : 'All Time';

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((prev) => !prev)}
        className={`flex min-h-[48px] items-center gap-2 rounded-full border px-4 text-sm font-semibold transition-colors ${
          active
            ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
            : 'border-white/10 bg-[#0A0A0A] text-[#888888] hover:text-white'
        }`}
      >
        <Calendar size={17} />
        {rangeLabel}
      </button>
      {open && (
        <RangeCalendarPopover
          initialFrom={start}
          initialTo={end}
          onApply={(nextStart, nextEnd) => {
            onApply(nextStart, nextEnd);
            setOpen(false);
          }}
          onPreset={(preset) => {
            onPreset(preset);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

export default function FilterBar({
  range,
  onRangeChange,
  selectedPlatforms,
  onTogglePlatform,
  onClearPlatforms,
  platformConfig,
  models,
  selectedModel,
  onModelChange,
}: FilterBarProps) {
  const [period, setPeriod] = useState<PeriodPill>('all');

  const applyPeriod = (next: PeriodPill) => {
    setPeriod(next);
    if (next === 'all') {
      onRangeChange(null);
      return;
    }
    const now = new Date();
    const start =
      next === 'week'
        ? startOfWeek(now)
        : next === 'last7'
          ? addDays(now, -6)
          : next === 'last30'
            ? addDays(now, -29)
            : new Date(now.getFullYear(), now.getMonth(), 1);
    onRangeChange({ start: isoDate(start), end: isoDate(now) });
  };

  const modelPill = (active: boolean) =>
    'shrink-0 whitespace-nowrap rounded-full border px-4 py-1.5 text-xs transition-colors ' +
    (active
      ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
      : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white');

  return (
    <div className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-6">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="mr-1 text-xs font-medium uppercase tracking-wide text-[#888888]">Model</h3>
        <div className="flex max-w-full gap-2 overflow-x-auto pb-1">
          <button onClick={() => onModelChange('all')} className={modelPill(selectedModel === 'all')}>
            All Models
          </button>
          {models.map((creator) => {
            const label = safeTrim(creator.display_name) || safeTrim(creator.handle) || 'Unnamed model';
            return (
              <button
                key={creator.id}
                onClick={() => onModelChange(creator.id)}
                className={modelPill(selectedModel === creator.id)}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <RangePicker
          start={range?.start ?? null}
          end={range?.end ?? null}
          onApply={(start, end) => {
            setPeriod('all');
            onRangeChange(start || end ? { start: start ?? end!, end: end ?? start! } : null);
          }}
          onPreset={applyPeriod}
        />
        <div className="flex items-center gap-2">
          {(
            [
              { key: 'week' as const, label: 'This Week' },
              { key: 'last7' as const, label: 'Last 7 Days' },
              { key: 'month' as const, label: 'This Month' },
              { key: 'last30' as const, label: 'Last 30 Days' },
              { key: 'all' as const, label: 'All Time' },
            ]
          ).map((pill) => (
            <button
              key={pill.key}
              onClick={() => applyPeriod(pill.key)}
              className={
                'rounded-full border px-4 py-1.5 text-xs transition-colors ' +
                (period === pill.key
                  ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                  : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
              }
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        {CATEGORIES.map(({ key, title }) => (
          <div key={key} className="rounded-xl border border-white/10 bg-[#111111] p-4">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-medium uppercase tracking-wide text-[#888888]">{title}</h4>
              {key === 'streaming' && (
                <button
                  onClick={onClearPlatforms}
                  className={
                    'rounded-full border px-3 py-1 text-[10px] font-semibold transition-colors ' +
                    (selectedPlatforms.length === 0
                      ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                      : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
                  }
                >
                  All Active Platforms
                </button>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {platformsForCategory(key, platformConfig).map((platform) => {
                const active = selectedPlatforms.includes(platform);
                return (
                  <button
                    key={key + platform}
                    onClick={() => onTogglePlatform(platform)}
                    className={
                      'rounded-full border px-3 py-1.5 text-xs transition-colors ' +
                      (active
                        ? 'border-[#FF1493]/60 bg-[#FF1493]/15 text-[#FF1493]'
                        : 'border-white/10 bg-black/40 text-[#888888] hover:border-white/25 hover:text-white')
                    }
                  >
                    {platform}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {(selectedPlatforms.length > 0 || range || selectedModel !== 'all') && (
        <div className="mt-4 flex items-center justify-between">
          <p className="text-xs text-[#666666]">
            {[
              selectedModel !== 'all'
                ? safeTrim(models.find((c) => c.id === selectedModel)?.display_name) ||
                  safeTrim(models.find((c) => c.id === selectedModel)?.handle) ||
                  'Selected model'
                : null,
              selectedPlatforms.length > 0
                ? selectedPlatforms.length + ' platform' + (selectedPlatforms.length === 1 ? '' : 's') + ' selected'
                : null,
              range ? fmtRangeLabel(range.start, range.end) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <button
            onClick={() => {
              onRangeChange(null);
              onModelChange('all');
              onClearPlatforms();
            }}
            className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[#888888] transition-colors hover:bg-white/5 hover:text-white"
          >
            <X size={12} />
            Clear filters
          </button>
        </div>
      )}
    </div>
  );
}
