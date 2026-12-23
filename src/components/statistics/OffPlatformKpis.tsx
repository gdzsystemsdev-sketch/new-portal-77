/* Off-Platform KPIs — derived-only admin section for Statistics. Everything
   is computed on the fly from existing off-platform revenue entries inside
   the active dd/mm/yyyy range and model filter. No duplicate storage, zero
   Supabase, zero network. */

import { useMemo, useState } from 'react';
import { ArrowUpDown, Globe } from 'lucide-react';
import type { Creator } from '@/lib/supabase';
import { isoToDdMmYyyy } from '@/lib/payouts';
import { modelDisplayName, type RevenueEntry } from '@/lib/statistics';
import { safeTrim } from '@/lib/strings';
import SectionAccordion from '@/components/statistics/SectionAccordion';

export interface OffPlatformSectionState {
  agency: boolean;
  models: boolean;
}

interface OffPlatformKpisProps {
  entries: RevenueEntry[];
  creators: Creator[];
  range: { start: string; end: string } | null;
  modelFilter: string;
  streamingGross: number;
  open: OffPlatformSectionState;
  onToggle: (key: keyof OffPlatformSectionState) => void;
}

type SortKey = 'gross' | 'share' | 'avgDay' | 'entries' | 'model';

interface OffModelRow {
  key: string;
  name: string;
  gross: number;
  shareOfModel: number | null;
  avgDay: number | null;
  entries: number;
  topSource: string;
  peakAmount: number;
  peakDate: string;
}

function fmtUsd(value: number): string {
  return (
    '$' +
    (Number.isFinite(value) ? value : 0).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

function fmtNum(value: number | null, suffix = ''): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return (Math.round(value * 10) / 10).toLocaleString('en-US') + suffix;
}

function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function inRange(dateIso: string, range: { start: string; end: string } | null): boolean {
  const iso = safeTrim(dateIso);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  if (!range) return true;
  return iso >= range.start && iso <= range.end;
}

/* Whole calendar days covered by the active range (1 when no range). */
function rangeDayCount(range: { start: string; end: string } | null): number {
  if (!range) return 1;
  const [ys, ms, ds] = range.start.split('-').map(Number);
  const [ye, me, de] = range.end.split('-').map(Number);
  const start = new Date(ys || 1970, (ms || 1) - 1, ds || 1).getTime();
  const end = new Date(ye || 1970, (me || 1) - 1, de || 1).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return 1;
  return Math.round((end - start) / 86400000) + 1;
}

export default function OffPlatformKpis({ entries, creators, range, modelFilter, streamingGross, open, onToggle }: OffPlatformKpisProps) {
  const [sortKey, setSortKey] = useState<SortKey>('gross');
  const [sortDesc, setSortDesc] = useState(true);

  const modelScoped = (creatorId: string) => modelFilter === 'all' || creatorId === modelFilter;

  const scoped = useMemo(() => {
    return entries.filter((entry) => {
      if (entry.source !== 'off_platform') return false;
      if (!inRange(entry.entry_date, range)) return false;
      if (modelFilter === 'all') return true;
      const id = safeTrim(entry.creator_id);
      if (id) return id === modelFilter;
      const name = safeTrim(modelDisplayName(entry, creators)).toLowerCase();
      const selected = creators.find((c) => safeTrim(c.id) === safeTrim(modelFilter));
      if (!selected) return name === 'unassigned';
      return (
        name === safeTrim(selected.display_name).toLowerCase() ||
        (safeTrim(selected.handle) !== '' && name === safeTrim(selected.handle).toLowerCase().replace(/^@+/, ''))
      );
    });
  }, [entries, range, modelFilter, creators]);

  const stats = useMemo(() => {
    const days = new Set<string>();
    const modelKeys = new Set<string>();
    let gross = 0;
    let peakAmount = 0;
    let peakDate = '';
    const sourceTotals = new Map<string, number>();
    for (const entry of scoped) {
      const g = Number(entry.gross_usd) || 0;
      gross += g;
      days.add(safeTrim(entry.entry_date));
      const key = safeTrim(entry.creator_id) || 'unassigned:' + safeTrim(entry.model_name);
      modelKeys.add(key);
      const source = safeTrim(entry.platform) || 'Unspecified';
      sourceTotals.set(source, (sourceTotals.get(source) ?? 0) + g);
      if (g > peakAmount) {
        peakAmount = g;
        peakDate = safeTrim(entry.entry_date);
      }
    }
    let topSource = '—';
    let topSourceTotal = 0;
    for (const [source, total] of sourceTotals) {
      if (total > topSourceTotal) {
        topSource = source;
        topSourceTotal = total;
      }
    }
    const dayCount = rangeDayCount(range);
    const perModelDays = new Map<string, Set<string>>();
    const perModelGross = new Map<string, number>();
    for (const entry of scoped) {
      const key = safeTrim(entry.creator_id) || 'unassigned:' + safeTrim(entry.model_name);
      perModelGross.set(key, (perModelGross.get(key) ?? 0) + (Number(entry.gross_usd) || 0));
      const daySet = perModelDays.get(key) ?? new Set<string>();
      daySet.add(safeTrim(entry.entry_date));
      perModelDays.set(key, daySet);
    }
    return {
      gross,
      entryCount: scoped.length,
      activeModels: modelKeys.size,
      days: days.size,
      avgDay: gross / dayCount,
      avgModel: modelKeys.size > 0 ? gross / modelKeys.size : null,
      shareOfTotal:
        gross + streamingGross > 0 ? (gross / (gross + streamingGross)) * 100 : null,
      avgTicket: scoped.length > 0 ? gross / scoped.length : null,
      peakAmount,
      peakDate,
      topSource: topSourceTotal > 0 ? topSource : '—',
      perModelDays,
      perModelGross,
    };
  }, [scoped, range, streamingGross]);

  const rows = useMemo<OffModelRow[]>(() => {
    const list: OffModelRow[] = [];
    for (const [key, gross] of stats.perModelGross) {
      const creator = creators.find((c) => safeTrim(c.id) === key.split('unassigned:')[0] && safeTrim(c.id) !== '');
      const name = creator
        ? safeTrim(creator.display_name) || safeTrim(creator.handle) || 'Unnamed model'
        : key.startsWith('unassigned:')
          ? safeTrim(key.slice('unassigned:'.length)) || 'Unassigned'
          : 'Unknown';
      const modelEntries = scoped.filter(
        (entry) => (safeTrim(entry.creator_id) || 'unassigned:' + safeTrim(entry.model_name)) === key
      );
      const sourceTotals = new Map<string, number>();
      for (const entry of modelEntries) {
        const source = safeTrim(entry.platform) || 'Unspecified';
        sourceTotals.set(source, (sourceTotals.get(source) ?? 0) + (Number(entry.gross_usd) || 0));
      }
      let topSource = '—';
      let topTotal = 0;
      for (const [source, total] of sourceTotals) {
        if (total > topTotal) {
          topSource = source;
          topTotal = total;
        }
      }
      const modelTotalGross = entries
        .filter((entry) => inRange(entry.entry_date, range) && (safeTrim(entry.creator_id) || 'unassigned:' + safeTrim(entry.model_name)) === key)
        .reduce((sum, entry) => sum + (Number(entry.gross_usd) || 0), 0);
      const daySet = stats.perModelDays.get(key) ?? new Set<string>();
      let peakAmount = 0;
      let peakDate = '';
      for (const entry of modelEntries) {
        const g = Number(entry.gross_usd) || 0;
        if (g > peakAmount) {
          peakAmount = g;
          peakDate = safeTrim(entry.entry_date);
        }
      }
      list.push({
        key,
        name,
        gross,
        shareOfModel: modelTotalGross > 0 ? (gross / modelTotalGross) * 100 : null,
        avgDay: daySet.size > 0 ? gross / daySet.size : null,
        entries: modelEntries.length,
        topSource,
        peakAmount,
        peakDate,
      });
    }
    const value = (row: OffModelRow): number => {
      switch (sortKey) {
        case 'gross': return row.gross;
        case 'share': return row.shareOfModel ?? -1;
        case 'avgDay': return row.avgDay ?? -1;
        case 'entries': return row.entries;
        case 'model': return 0;
      }
    };
    list.sort((a, b) => {
      if (sortKey === 'model') {
        const cmp = a.name.localeCompare(b.name);
        return sortDesc ? -cmp : cmp;
      }
      return sortDesc ? value(b) - value(a) : value(a) - value(b);
    });
    return list;
  }, [stats, scoped, creators, entries, range, sortKey, sortDesc]);

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) setSortDesc((prev) => !prev);
    else {
      setSortKey(key);
      setSortDesc(true);
    }
  };

  const sortIcon = (key: SortKey) => (
    <ArrowUpDown
      size={11}
      className={'inline ml-1 ' + (sortKey === key ? 'text-[#FF1493]' : 'text-[#555555] opacity-50')}
    />
  );

  const kpiCards = [
    { label: 'TOTAL OFF-PLATFORM REVENUE', value: fmtUsd(stats.gross), note: 'Off-platform entries in the selected range' },
    { label: 'AVG / DAY', value: fmtUsd(stats.avgDay), note: 'Total ÷ days in the selected range' },
    { label: 'AVG / ACTIVE MODEL', value: stats.avgModel === null ? '—' : fmtUsd(stats.avgModel), note: 'Total ÷ models with off-platform activity' },
    { label: 'SHARE OF TOTAL REVENUE', value: stats.shareOfTotal === null ? '—' : fmtNum(stats.shareOfTotal, '%'), note: 'Off-platform ÷ (streaming + off-platform)' },
    { label: 'TRANSACTIONS & AVG TICKET', value: stats.entryCount > 0 ? stats.entryCount + ' · ' + fmtUsd(stats.avgTicket ?? 0) : '—', note: 'Logged off-platform entries · average amount' },
  ];

  return (
    <div className="mt-6 space-y-4">
      <SectionAccordion
        title="Off-Platform KPIs (Agency)"
        subtitle="Computed live from logged off-platform entries in the selected range."
        icon={<Globe size={17} />}
        iconClass="bg-sky-400/15 text-sky-300"
        summary={stats.gross > 0 ? fmtUsd(stats.gross) : '—'}
        open={open.agency}
        onToggle={() => onToggle('agency')}
      >
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {kpiCards.map((kpi) => (
            <div key={kpi.label} className="rounded-2xl border border-white/10 bg-[#0A0A0A] p-5">
              <p className="text-[11px] tracking-wide text-[#888888]">{kpi.label}</p>
              <p className="mt-3 text-2xl font-semibold text-white">{kpi.value}</p>
              <p className="mt-2 text-xs text-[#666666]">{kpi.note}</p>
            </div>
          ))}
        </div>
      </SectionAccordion>

      <SectionAccordion
        title="Per-Model Off-Platform Table"
        subtitle="Click a column header to sort. Peak day shows the single largest logged entry."
        icon={<Globe size={17} />}
        iconClass="bg-sky-400/15 text-sky-300"
        summary={rows.length === 0 ? '0 models' : rows.length + ' · ' + fmtUsd(stats.gross)}
        open={open.models}
        onToggle={() => onToggle('models')}
      >
        {rows.length === 0 ? (
          <div className="flex min-h-[140px] items-center justify-center">
            <p className="text-sm text-[#666666]">
              No off-platform entries in the selected range yet.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase tracking-wide text-[#888888]">
                  <th className="px-6 py-3 font-medium">
                    <button type="button" onClick={() => toggleSort('model')} className="transition-colors hover:text-white">Model{sortIcon('model')}</button>
                  </th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => toggleSort('gross')} className="transition-colors hover:text-white">Total Off-Platform{sortIcon('gross')}</button>
                  </th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => toggleSort('share')} className="transition-colors hover:text-white">Share of Model's Total{sortIcon('share')}</button>
                  </th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => toggleSort('avgDay')} className="transition-colors hover:text-white">Avg / Day{sortIcon('avgDay')}</button>
                  </th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => toggleSort('entries')} className="transition-colors hover:text-white">Logged Entries{sortIcon('entries')}</button>
                  </th>
                  <th className="px-4 py-3 font-medium">Top Source</th>
                  <th className="px-6 py-3 font-medium">Peak Day</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.key} className="border-b border-white/5 text-[#888888] last:border-0 hover:bg-white/[0.03]">
                    <td className="px-6 py-3.5 font-medium text-white">{row.name}</td>
                    <td className="px-4 py-3.5 text-white">{fmtUsd(row.gross)}</td>
                    <td className="px-4 py-3.5 text-[#FF1493]">{row.shareOfModel === null ? '—' : fmtNum(row.shareOfModel, '%')}</td>
                    <td className="px-4 py-3.5">{row.avgDay === null ? '—' : fmtUsd(row.avgDay)}</td>
                    <td className="px-4 py-3.5">{row.entries}</td>
                    <td className="px-4 py-3.5">
                      <span className="rounded-full border border-white/10 bg-black/40 px-2 py-0.5 text-[10px]">{row.topSource}</span>
                    </td>
                    <td className="px-6 py-3.5">
                      {row.peakAmount > 0 && row.peakDate ? (
                        <span className="text-white">
                          {fmtUsd(row.peakAmount)}
                          <span className="ml-2 text-xs text-[#888888]">{isoToDdMmYyyy(row.peakDate)}</span>
                        </span>
                      ) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionAccordion>
    </div>
  );
}
