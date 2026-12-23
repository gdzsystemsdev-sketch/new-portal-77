/* Stream Efficiency & Averages — derived-only admin section for Statistics.
   Every figure is computed on the fly from completed streaming shifts
   (schedule_shifts) plus revenue entries inside the active dd/mm/yyyy date
   range and model filter. Nothing is ever stored. Completed streams only —
   Scheduled / Missed bookings never skew the averages. Zero Supabase, zero
   network (reads the shared local snapshot store). */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, Clock, Gauge, Layers, User } from 'lucide-react';
import type { Creator } from '@/lib/supabase';
import { assignmentsOf, durationMinutes, loadShifts, type Shift } from '@/lib/schedule';
import { isoToDdMmYyyy } from '@/lib/payouts';
import { loadTeamRecords, type TeamOnboardingRecord } from '@/lib/teamOnboarding';
import { safeTrim } from '@/lib/strings';
import { subscribe } from '@/lib/snapshotStore';
import SectionAccordion from '@/components/statistics/SectionAccordion';
import type { RevenueEntry } from '@/lib/statistics';

export interface StreamSectionState {
  kpis: boolean;
  platforms: boolean;
  models: boolean;
}

interface StreamEfficiencyProps {
  entries: RevenueEntry[];
  creators: Creator[];
  range: { start: string; end: string } | null;
  modelFilter: string;
  selectedPlatforms: string[];
  open: StreamSectionState;
  onToggle: (key: keyof StreamSectionState) => void;
}

type SortKey = 'gross' | 'avgStream' | 'avgHour';
type PlatformSortKey = 'platform' | 'models' | 'booked' | 'completed' | 'hours' | 'gross' | 'avgStream' | 'avgHour' | 'share';

interface PlatformEffRow {
  platform: string;
  models: number;
  booked: number;
  completed: number;
  hours: number;
  gross: number;
  avgStream: number | null;
  avgHour: number | null;
  share: number | null;
  peakGross: number;
  peakDate: string;
}

interface ModelPlatformRow {
  platform: string;
  booked: number;
  completed: number;
  hours: number;
  extraHours: number;
  gross: number;
  avgStream: number | null;
  avgHour: number | null;
  peakGross: number;
  peakDate: string;
}

interface ModelEffRow {
  creatorId: string;
  name: string;
  platforms: string[];
  booked: number;
  completed: number;
  actualHours: number;
  extraHours: number;
  gross: number;
  avgStream: number | null;
  avgHour: number | null;
  peakGross: number;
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

function inRange(dateIso: string, range: { start: string; end: string } | null): boolean {
  const iso = safeTrim(dateIso);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  if (!range) return true;
  return iso >= range.start && iso <= range.end;
}

export default function StreamEfficiency({ entries, creators, range, modelFilter, selectedPlatforms, open, onToggle }: StreamEfficiencyProps) {
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [teamRecords, setTeamRecords] = useState<TeamOnboardingRecord[]>([]);
  const [sortKey, setSortKey] = useState<SortKey>('gross');
  const [sortDesc, setSortDesc] = useState(true);
  const [drillModel, setDrillModel] = useState<string | null>(null);

  useEffect(() => {
    setDrillModel((prev) => (prev && prev !== modelFilter ? null : prev));
  }, [modelFilter]);

  const platformAllowed = useCallback(
    (platform: string) => selectedPlatforms.length === 0 || selectedPlatforms.includes(safeTrim(platform)),
    [selectedPlatforms]
  );

  useEffect(() => {
    const reload = async () => {
      const [shiftRows, team] = await Promise.all([loadShifts(), Promise.resolve(loadTeamRecords())]);
      setShifts(shiftRows);
      setTeamRecords(team);
    };
    reload();
    return subscribe(reload);
  }, []);

  /* Hourly rate per team member id (only pay structures that include an
     hourly component can be charged against stream hours). */
  const hourlyRates = useMemo(() => {
    const map = new Map<string, number>();
    for (const member of teamRecords) {
      if (member.status !== 'approved' || !member.pay) continue;
      const usesHourly = member.pay.type === 'hourly' || member.pay.type === 'hourly_percentage';
      if (usesHourly && member.pay.hourlyRate > 0) map.set(member.id, member.pay.hourlyRate);
    }
    return map;
  }, [teamRecords]);

  const creatorName = useCallback(
    (id: string) => creators.find((c) => c.id === id)?.display_name ?? 'Unknown',
    [creators]
  );

  const modelScoped = useCallback(
    (creatorId: string) => modelFilter === 'all' || creatorId === modelFilter,
    [modelFilter]
  );

  const drillScoped = useCallback(
    (creatorId: string) => drillModel === null || creatorId === drillModel,
    [drillModel]
  );

  /* Gross per (creator, calendar day) from revenue entries inside the range
     and model filter — a completed stream's gross is everything its model
     earned on that stream's date. */
  /* Gross per (creator, platform, calendar day) from streaming revenue
     entries inside the range, model and platform filters — a completed
     stream's gross is everything its model earned on that stream's date. */
  const grossByCreatorPlatformDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const entry of entries) {
      if (entry.source !== 'streaming') continue;
      const date = safeTrim(entry.entry_date);
      if (!inRange(date, range)) continue;
      let creatorId = safeTrim(entry.creator_id);
      if (!creatorId) {
        const name = safeTrim(entry.model_name).toLowerCase();
        const match = creators.find(
          (c) =>
            safeTrim(c.display_name).toLowerCase() === name ||
            safeTrim(c.handle).toLowerCase().replace(/^@+/, '') === name.replace(/^@+/, '')
        );
        creatorId = match?.id ?? '';
      }
      if (!creatorId || !modelScoped(creatorId)) continue;
      if (!platformAllowed(entry.platform)) continue;
      const key = creatorId + '|' + safeTrim(entry.platform) + '|' + date;
      map.set(key, (map.get(key) ?? 0) + (Number(entry.gross_usd) || 0));
    }
    return map;
  }, [entries, range, modelScoped, platformAllowed, creators]);

  const grossFor = useCallback(
    (creatorId: string, platform: string, date: string) => {
      const direct = grossByCreatorPlatformDate.get(creatorId + '|' + safeTrim(platform) + '|' + date);
      if (direct !== undefined) return direct;
      if (selectedPlatforms.length > 0) return 0;
      // Unfiltered view: attribute the model's whole streaming day gross
      // to the shift, regardless of which platform label the entry used.
      let total = 0;
      for (const [key, value] of grossByCreatorPlatformDate) {
        if (key.startsWith(creatorId + '|') && key.endsWith('|' + date)) total += value;
      }
      return total;
    },
    [grossByCreatorPlatformDate, selectedPlatforms.length]
  );

  /* Per-stream stats for completed streams only, inside every active filter. */
  const completedStats = useMemo(() => {
    const stats: { shift: Shift; creatorId: string; actualHours: number; extraHours: number; gross: number; staffCost: number }[] = [];
    for (const shift of shifts) {
      if (shift.category !== 'streaming') continue;
      if (!inRange(shift.shift_date, range)) continue;
      if (!modelScoped(shift.creator_id)) continue;
      if (!platformAllowed(shift.platform)) continue;
      if (safeTrim(shift.status) !== 'Completed') continue;
      const extraHours = assignmentsOf(shift).reduce(
        (sum, slot) => sum + (typeof slot.extraHours === 'number' && slot.extraHours > 0 ? slot.extraHours : 0),
        0
      );
      const baseHours = durationMinutes(shift) / 60;
      const gross = grossFor(shift.creator_id, shift.platform, shift.shift_date);
      let staffCost = 0;
      for (const slot of assignmentsOf(shift)) {
        if (slot.status !== 'confirmed' || !slot.assignedMemberId) continue;
        const rate = hourlyRates.get(slot.assignedMemberId);
        if (!rate) continue;
        staffCost += (baseHours + (typeof slot.extraHours === 'number' && slot.extraHours > 0 ? slot.extraHours : 0)) * rate;
      }
      stats.push({ shift, creatorId: shift.creator_id, actualHours: baseHours + extraHours, extraHours, gross, staffCost });
    }
    return stats;
  }, [shifts, range, modelScoped, platformAllowed, grossFor, hourlyRates]);

  /* Top KPI figures — null renders as an em dash. */
  const kpis = useMemo(() => {
    const booked = shifts.filter(
      (s) =>
        s.category === 'streaming' &&
        inRange(s.shift_date, range) &&
        modelScoped(s.creator_id) &&
        platformAllowed(s.platform)
    ).length;
    const completed = completedStats.length;
    const gross = completedStats.reduce((sum, s) => sum + s.gross, 0);
    const hours = completedStats.reduce((sum, s) => sum + s.actualHours, 0);
    const extraHours = completedStats.reduce((sum, s) => sum + s.extraHours, 0);
    const staffCost = completedStats.reduce((sum, s) => sum + s.staffCost, 0);
    return {
      avgStream: completed > 0 ? gross / completed : null,
      eph: hours > 0 ? gross / hours : null,
      completion: booked > 0 ? (completed / booked) * 100 : null,
      extraRatio: hours > 0 ? (extraHours / hours) * 100 : null,
      netMargin: hours > 0 ? (gross - staffCost) / hours : null,
    };
  }, [shifts, range, modelScoped, platformAllowed, completedStats]);

  /* Per-model comparison rows (all filters + drill-down applied). */
  const rows = useMemo<ModelEffRow[]>(() => {
    const byModel = new Map<
      string,
      { platforms: Set<string>; booked: number; completed: number; hours: number; extra: number; gross: number; peak: number; peakDate: string }
    >();
    for (const shift of shifts) {
      if (shift.category !== 'streaming') continue;
      if (!inRange(shift.shift_date, range)) continue;
      if (!modelScoped(shift.creator_id)) continue;
      if (!platformAllowed(shift.platform)) continue;
      if (!drillScoped(shift.creator_id)) continue;
      const entry =
        byModel.get(shift.creator_id) ??
        { platforms: new Set<string>(), booked: 0, completed: 0, hours: 0, extra: 0, gross: 0, peak: 0, peakDate: '' };
      entry.platforms.add(safeTrim(shift.platform) || 'Unspecified');
      entry.booked += 1;
      if (safeTrim(shift.status) === 'Completed') {
        entry.completed += 1;
        const extra = assignmentsOf(shift).reduce(
          (sum, slot) => sum + (typeof slot.extraHours === 'number' && slot.extraHours > 0 ? slot.extraHours : 0),
          0
        );
        const gross = grossFor(shift.creator_id, shift.platform, shift.shift_date);
        entry.hours += durationMinutes(shift) / 60 + extra;
        entry.extra += extra;
        entry.gross += gross;
        if (gross > entry.peak) {
          entry.peak = gross;
          entry.peakDate = shift.shift_date;
        }
      }
      byModel.set(shift.creator_id, entry);
    }
    const list: ModelEffRow[] = [];
    for (const [creatorId, entry] of byModel) {
      list.push({
        creatorId,
        name: creatorName(creatorId),
        platforms: Array.from(entry.platforms),
        booked: entry.booked,
        completed: entry.completed,
        actualHours: entry.hours,
        extraHours: entry.extra,
        gross: entry.gross,
        avgStream: entry.completed > 0 ? entry.gross / entry.completed : null,
        avgHour: entry.hours > 0 ? entry.gross / entry.hours : null,
        peakGross: entry.peak,
        peakDate: entry.peakDate,
      });
    }
    return list.sort((a, b) => {
      const av = a[sortKey] ?? -1;
      const bv = b[sortKey] ?? -1;
      return sortDesc ? bv - av : av - bv;
    });
  }, [shifts, range, modelScoped, platformAllowed, drillScoped, grossFor, creatorName, sortKey, sortDesc]);

  /* Platform breakdown — same filters, grouped by the shift's platform. */
  const platformRows = useMemo<PlatformEffRow[]>(() => {
    const byPlatform = new Map<
      string,
      { models: Set<string>; booked: number; completed: number; hours: number; gross: number; peak: number; peakDate: string }
    >();
    for (const shift of shifts) {
      if (shift.category !== 'streaming') continue;
      if (!inRange(shift.shift_date, range)) continue;
      if (!modelScoped(shift.creator_id)) continue;
      if (!platformAllowed(shift.platform)) continue;
      const platform = safeTrim(shift.platform) || 'Unspecified';
      const entry =
        byPlatform.get(platform) ??
        { models: new Set<string>(), booked: 0, completed: 0, hours: 0, gross: 0, peak: 0, peakDate: '' };
      entry.models.add(shift.creator_id);
      entry.booked += 1;
      if (safeTrim(shift.status) === 'Completed') {
        entry.completed += 1;
        const extra = assignmentsOf(shift).reduce(
          (sum, slot) => sum + (typeof slot.extraHours === 'number' && slot.extraHours > 0 ? slot.extraHours : 0),
          0
        );
        const gross = grossFor(shift.creator_id, shift.platform, shift.shift_date);
        entry.hours += durationMinutes(shift) / 60 + extra;
        entry.gross += gross;
        if (gross > entry.peak) {
          entry.peak = gross;
          entry.peakDate = shift.shift_date;
        }
      }
      byPlatform.set(platform, entry);
    }
    const totalGross = Array.from(byPlatform.values()).reduce((sum, e) => sum + e.gross, 0);
    return Array.from(byPlatform.entries())
      .map(([platform, entry]) => ({
        platform,
        models: entry.models.size,
        booked: entry.booked,
        completed: entry.completed,
        hours: entry.hours,
        gross: entry.gross,
        avgStream: entry.completed > 0 ? entry.gross / entry.completed : null,
        avgHour: entry.hours > 0 ? entry.gross / entry.hours : null,
        share: totalGross > 0 ? (entry.gross / totalGross) * 100 : null,
        peakGross: entry.peak,
        peakDate: entry.peakDate,
      }))
      .sort((a, b) => b.gross - a.gross);
  }, [shifts, range, modelScoped, platformAllowed, grossFor]);

  /* Per-platform stats for the drilled-into model (or selected model). */
  const drillRows = useMemo<ModelPlatformRow[]>(() => {
    const target = drillModel ?? (modelFilter !== 'all' ? modelFilter : null);
    if (!target) return [];
    const byPlatform = new Map<
      string,
      { booked: number; completed: number; hours: number; extra: number; gross: number; peak: number; peakDate: string }
    >();
    for (const shift of shifts) {
      if (shift.category !== 'streaming') continue;
      if (shift.creator_id !== target) continue;
      if (!inRange(shift.shift_date, range)) continue;
      if (!platformAllowed(shift.platform)) continue;
      const platform = safeTrim(shift.platform) || 'Unspecified';
      const entry =
        byPlatform.get(platform) ??
        { booked: 0, completed: 0, hours: 0, extra: 0, gross: 0, peak: 0, peakDate: '' };
      entry.booked += 1;
      if (safeTrim(shift.status) === 'Completed') {
        entry.completed += 1;
        const extra = assignmentsOf(shift).reduce(
          (sum, slot) => sum + (typeof slot.extraHours === 'number' && slot.extraHours > 0 ? slot.extraHours : 0),
          0
        );
        const gross = grossFor(target, shift.platform, shift.shift_date);
        entry.hours += durationMinutes(shift) / 60 + extra;
        entry.extra += extra;
        entry.gross += gross;
        if (gross > entry.peak) {
          entry.peak = gross;
          entry.peakDate = shift.shift_date;
        }
      }
      byPlatform.set(platform, entry);
    }
    return Array.from(byPlatform.entries())
      .map(([platform, entry]) => ({
        platform,
        booked: entry.booked,
        completed: entry.completed,
        hours: entry.hours,
        extraHours: entry.extra,
        gross: entry.gross,
        avgStream: entry.completed > 0 ? entry.gross / entry.completed : null,
        avgHour: entry.hours > 0 ? entry.gross / entry.hours : null,
        peakGross: entry.peak,
        peakDate: entry.peakDate,
      }))
      .sort((a, b) => b.gross - a.gross);
  }, [shifts, range, platformAllowed, grossFor, drillModel, modelFilter]);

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
      className={
        'inline ml-1 ' + (sortKey === key ? 'text-[#FF1493]' : 'text-[#555555] opacity-50')
      }
    />
  );

  const platformSort = (row: PlatformEffRow, key: PlatformSortKey): number | string => {
    switch (key) {
      case 'platform': return row.platform;
      case 'models': return row.models;
      case 'booked': return row.booked;
      case 'completed': return row.completed;
      case 'hours': return row.hours;
      case 'gross': return row.gross;
      case 'avgStream': return row.avgStream ?? -1;
      case 'avgHour': return row.avgHour ?? -1;
      case 'share': return row.share ?? -1;
    }
  };

  const [platSortKey, setPlatSortKey] = useState<PlatformSortKey>('gross');
  const [platSortDesc, setPlatSortDesc] = useState(true);
  const sortedPlatformRows = useMemo(() => {
    const list = [...platformRows];
    list.sort((a, b) => {
      const av = platformSort(a, platSortKey);
      const bv = platformSort(b, platSortKey);
      const cmp = typeof av === 'string' && typeof bv === 'string'
        ? av.localeCompare(bv)
        : (av as number) - (bv as number);
      return platSortDesc ? -cmp : cmp;
    });
    return list;
  }, [platformRows, platSortKey, platSortDesc]);

  const togglePlatSort = (key: PlatformSortKey) => {
    if (key === platSortKey) setPlatSortDesc((prev) => !prev);
    else {
      setPlatSortKey(key);
      setPlatSortDesc(true);
    }
  };

  const platSortIcon = (key: PlatformSortKey) => (
    <ArrowUpDown
      size={11}
      className={'inline ml-1 ' + (platSortKey === key ? 'text-[#FF1493]' : 'text-[#555555] opacity-50')}
    />
  );

  const kpiCards = [
    { label: 'AVG EARNINGS / STREAM', value: kpis.avgStream === null ? '—' : fmtUsd(kpis.avgStream), note: 'Completed stream gross ÷ completed streams' },
    { label: 'EARNINGS / STREAM HOUR', value: kpis.eph === null ? '—' : fmtUsd(kpis.eph), note: 'Completed gross ÷ actual hours (incl. extra)' },
    { label: 'COMPLETION RATE', value: kpis.completion === null ? '—' : fmtNum(kpis.completion, '%'), note: 'Completed ÷ booked streams' },
    { label: 'EXTRA-HOURS RATIO', value: kpis.extraRatio === null ? '—' : fmtNum(kpis.extraRatio, '%'), note: 'Extra hours ÷ actual hours' },
    { label: 'NET MARGIN / HOUR', value: kpis.netMargin === null ? '—' : fmtUsd(kpis.netMargin), note: '(Gross − staff payouts) ÷ actual hours' },
  ];

  const drillName =
    drillModel !== null
      ? creatorName(drillModel)
      : modelFilter !== 'all'
        ? creatorName(modelFilter)
        : null;

  const platformGrossTotal = sortedPlatformRows.reduce((sum, row) => sum + row.gross, 0);
  const modelGrossTotal = rows.reduce((sum, row) => sum + row.gross, 0);

  return (
    <div className="mt-6 space-y-4">
      <SectionAccordion
        title="Streaming Efficiency & Averages"
        subtitle="Completed streams only — scheduled or missed bookings never skew the averages."
        icon={<Gauge size={17} />}
        summary={kpis.eph === null ? 'EPH —' : 'EPH ' + fmtUsd(kpis.eph)}
        open={open.kpis}
        onToggle={() => onToggle('kpis')}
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
        title="Platform Breakdown (Per-Platform Averages)"
        subtitle="Per-platform averages across the active filters, with each platform's share of the filtered completed gross."
        icon={<Layers size={17} />}
        summary={sortedPlatformRows.length === 0 ? '0 platforms' : sortedPlatformRows.length + ' · ' + fmtUsd(platformGrossTotal)}
        open={open.platforms}
        onToggle={() => onToggle('platforms')}
      >
        {sortedPlatformRows.length === 0 ? (
          <div className="flex min-h-[120px] items-center justify-center">
            <p className="text-sm text-[#666666]">No streaming activity on the selected platforms yet.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1080px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase tracking-wide text-[#888888]">
                  <th className="px-6 py-3 font-medium">
                    <button type="button" onClick={() => togglePlatSort('platform')} className="transition-colors hover:text-white">Platform{platSortIcon('platform')}</button>
                  </th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => togglePlatSort('models')} className="transition-colors hover:text-white">Models Active{platSortIcon('models')}</button>
                  </th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => togglePlatSort('booked')} className="transition-colors hover:text-white">Booked / Completed{platSortIcon('booked')}</button>
                  </th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => togglePlatSort('hours')} className="transition-colors hover:text-white">Actual Hours{platSortIcon('hours')}</button>
                  </th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => togglePlatSort('gross')} className="transition-colors hover:text-white">Total Gross{platSortIcon('gross')}</button>
                  </th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => togglePlatSort('avgStream')} className="transition-colors hover:text-white">Avg / Stream{platSortIcon('avgStream')}</button>
                  </th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => togglePlatSort('avgHour')} className="transition-colors hover:text-white">Avg / Hour (EPH){platSortIcon('avgHour')}</button>
                  </th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => togglePlatSort('share')} className="transition-colors hover:text-white">Share{platSortIcon('share')}</button>
                  </th>
                  <th className="px-6 py-3 font-medium">Peak Stream</th>
                </tr>
              </thead>
              <tbody>
                {sortedPlatformRows.map((row) => (
                  <tr key={row.platform} className="border-b border-white/5 text-[#888888] last:border-0 hover:bg-white/[0.03]">
                    <td className="px-6 py-3.5 font-medium text-white">{row.platform}</td>
                    <td className="px-4 py-3.5">{row.models}</td>
                    <td className="px-4 py-3.5 text-white">{row.booked} / {row.completed}</td>
                    <td className="px-4 py-3.5">{fmtNum(row.hours, 'h')}</td>
                    <td className="px-4 py-3.5 text-white">{fmtUsd(row.gross)}</td>
                    <td className="px-4 py-3.5">{row.avgStream === null ? '—' : fmtUsd(row.avgStream)}</td>
                    <td className="px-4 py-3.5">{row.avgHour === null ? '—' : fmtUsd(row.avgHour)}</td>
                    <td className="px-4 py-3.5 text-[#FF1493]">{row.share === null ? '—' : fmtNum(row.share, '%')}</td>
                    <td className="px-6 py-3.5">
                      {row.peakGross > 0 && row.peakDate ? (
                        <span className="text-white">
                          {fmtUsd(row.peakGross)}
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

      <SectionAccordion
        title="Per-Model Streaming Table"
        subtitle="Click a row to drill into that model's per-platform stats."
        icon={<User size={17} />}
        summary={rows.length === 0 ? '0 models' : rows.length + ' · ' + fmtUsd(modelGrossTotal)}
        open={open.models}
        onToggle={() => onToggle('models')}
        headerExtra={
          drillName ? (
            <button
              onClick={() => setDrillModel(null)}
              className="hidden items-center gap-2 rounded-full border border-[#FF1493]/60 bg-[#FF1493]/15 px-3 py-1.5 text-xs font-semibold text-[#FF1493] transition-opacity hover:opacity-90 sm:flex"
            >
              {drillName} · Clear drill-down
            </button>
          ) : undefined
        }
      >
        {drillName && (
          <button
            onClick={() => setDrillModel(null)}
            className="mb-4 flex items-center gap-2 rounded-full border border-[#FF1493]/60 bg-[#FF1493]/15 px-3 py-1.5 text-xs font-semibold text-[#FF1493] transition-opacity hover:opacity-90 sm:hidden"
          >
            {drillName} · Clear drill-down
          </button>
        )}
        {rows.length === 0 ? (
          <div className="flex min-h-[140px] items-center justify-center">
            <p className="text-sm text-[#666666]">
              No streaming shifts in the selected range yet — book shifts on the Schedule to see efficiency here.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] text-left text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase tracking-wide text-[#888888]">
                  <th className="px-6 py-3 font-medium">Model Name</th>
                  <th className="px-4 py-3 font-medium">Active Platforms</th>
                  <th className="px-4 py-3 font-medium">Booked / Completed</th>
                  <th className="px-4 py-3 font-medium">Actual Hours</th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => toggleSort('gross')} className="transition-colors hover:text-white">
                      Total Gross{sortIcon('gross')}
                    </button>
                  </th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => toggleSort('avgStream')} className="transition-colors hover:text-white">
                      Avg / Stream{sortIcon('avgStream')}
                    </button>
                  </th>
                  <th className="px-4 py-3 font-medium">
                    <button type="button" onClick={() => toggleSort('avgHour')} className="transition-colors hover:text-white">
                      Avg / Hour (EPH){sortIcon('avgHour')}
                    </button>
                  </th>
                  <th className="px-6 py-3 font-medium">Peak Stream</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.creatorId}
                    onClick={() => setDrillModel((prev) => (prev === row.creatorId ? null : row.creatorId))}
                    className="cursor-pointer border-b border-white/5 text-[#888888] last:border-0 hover:bg-white/[0.03]"
                  >
                    <td className="px-6 py-3.5 font-medium text-white">{row.name}</td>
                    <td className="px-4 py-3.5">
                      <span className="flex flex-wrap gap-1">
                        {row.platforms.map((platform) => (
                          <span key={platform} className="rounded-full border border-white/10 bg-black/40 px-2 py-0.5 text-[10px] text-[#888888]">
                            {platform}
                          </span>
                        ))}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-white">
                      {row.booked} / {row.completed}
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="inline-flex items-center gap-2">
                        {fmtNum(row.actualHours, 'h')}
                        {row.extraHours > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#FF1493]/40 bg-[#FF1493]/10 px-2 py-0.5 text-[10px] font-semibold text-[#FF1493]">
                            <Clock size={9} />+{fmtNum(row.extraHours, 'h')} extra
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-white">{fmtUsd(row.gross)}</td>
                    <td className="px-4 py-3.5">{row.avgStream === null ? '—' : fmtUsd(row.avgStream)}</td>
                    <td className="px-4 py-3.5">{row.avgHour === null ? '—' : fmtUsd(row.avgHour)}</td>
                    <td className="px-6 py-3.5">
                      {row.peakGross > 0 && row.peakDate ? (
                        <span className="text-white">
                          {fmtUsd(row.peakGross)}
                          <span className="ml-2 text-xs text-[#888888]">{isoToDdMmYyyy(row.peakDate)}</span>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      {drillName && drillRows.length > 0 && (
        <div className="rounded-2xl border border-[#FF1493]/30 bg-[#FF1493]/[0.04] p-5">
          <h3 className="text-sm font-semibold tracking-tight text-white">
            {drillName} · Per-Platform Stats
          </h3>
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {drillRows.map((row) => (
              <div key={row.platform} className="rounded-xl border border-white/10 bg-[#0A0A0A] p-4">
                <div className="flex items-center justify-between">
                  <span className="rounded-full border border-[#FF1493]/40 bg-[#FF1493]/10 px-2.5 py-1 text-[11px] font-semibold text-[#FF1493]">
                    {row.platform}
                  </span>
                  <span className="text-[11px] text-[#888888]">{row.booked} / {row.completed} streams</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs text-[#888888]">
                  <span>Hours <span className="text-white">{fmtNum(row.hours, 'h')}{row.extraHours > 0 ? ' (+' + fmtNum(row.extraHours, 'h') + ' extra)' : ''}</span></span>
                  <span>Gross <span className="text-white">{fmtUsd(row.gross)}</span></span>
                  <span>Avg / Stream <span className="text-white">{row.avgStream === null ? '—' : fmtUsd(row.avgStream)}</span></span>
                  <span>Avg / Hour <span className="text-white">{row.avgHour === null ? '—' : fmtUsd(row.avgHour)}</span></span>
                  <span className="col-span-2">Peak <span className="text-white">{row.peakGross > 0 && row.peakDate ? fmtUsd(row.peakGross) + ' · ' + isoToDdMmYyyy(row.peakDate) : '—'}</span></span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      </SectionAccordion>
    </div>
  );
}
