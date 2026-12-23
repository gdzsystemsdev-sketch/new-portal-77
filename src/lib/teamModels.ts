/* Local-only data layer for the Team "Assigned Models" page.
   Reads the exact snapshot keys the Admin and Model portals write (creators,
   schedule_shifts, model_onboarding, revenue_entries, platform rosters,
   vaults, profile change requests) and scopes everything to one team
   member's assigned models. Sandbox previews get 1-2 pseudo assignments so
   every role's view is testable without touching real data.
   Zero Supabase, zero network. */

import { readTable, readKV, writeKV } from '@/lib/snapshotStore';
import { safeObj, safeTrim } from '@/lib/strings';
import { loadModelOnboarding, type ModelOnboardingState } from '@/lib/modelOnboarding';
import {
  loadProfile,
  loadEquipment,
  loadPrivacy,
  streamingPlatformsForModel,
  type ProfileSettings,
  type EquipmentSettings,
  type PrivacySettings,
} from '@/lib/modelSettings';
import { loadPlatformMetrics, type PlatformMetric } from '@/lib/modelStatistics';
import { loadAdminRevenueEntries, type AdminRevenueRow } from '@/lib/modelOverview';
import {
  loadContent as loadOffContent,
  loadNotes as loadOffNotes,
  loadCalls as loadOffCalls,
  type OffPlatformContentItem,
  type ChatterNote,
  type OffPlatformCall,
} from '@/lib/modelOffPlatform';
import {
  loadContent as loadSubContent,
  loadOrders as loadSubOrders,
  type SubscriptionContentItem,
  type CustomFanOrder,
} from '@/lib/modelSubscriptions';
import { loadContent as loadStreamContent, type ContentItem } from '@/lib/modelStreaming';
import { loadProfileChangeRequests, type ProfileChangeRequest } from '@/lib/profileChanges';
import type { TeamOnboardingRecord } from '@/lib/teamOnboarding';

export const SANDBOX_MODEL_ID = 'sandbox-preview-model';
export const SANDBOX_MODEL_ID_2 = 'sandbox-preview-model-2';
export const WEEKLY_HOURS_TARGET = 20;

/* ---------- Coaching notes & action items (per member + model) ---------- */

export interface CoachingEntry {
  id: string;
  title: string;
  body: string;
  done: boolean;
  createdAt: string;
}

export function loadCoachingEntries(memberId: string, modelId: string): CoachingEntry[] {
  const key = 'minicookies_team_coaching_' + safeTrim(memberId) + '_' + safeTrim(modelId);
  const parsed = readKV<unknown>(key, null);
  if (!Array.isArray(parsed)) return [];
  return (parsed as CoachingEntry[]).filter((entry) => entry && typeof entry.id === 'string');
}

export function saveCoachingEntries(memberId: string, modelId: string, entries: CoachingEntry[]): boolean {
  const key = 'minicookies_team_coaching_' + safeTrim(memberId) + '_' + safeTrim(modelId);
  return writeKV(key, entries);
}

/* ---------- Shift handoff notes (Stream Chatter, per model) ---------- */

export interface HandoffNote {
  id: string;
  body: string;
  author: string;
  createdAt: string; // ISO
}

export function loadHandoffNotes(modelId: string): HandoffNote[] {
  const parsed = readKV<unknown>('minicookies_team_handoff_' + safeTrim(modelId), null);
  if (!Array.isArray(parsed)) return [];
  return (parsed as HandoffNote[]).filter((entry) => entry && typeof entry.id === 'string');
}

export function saveHandoffNoteForModel(modelId: string, body: string, author: string): boolean {
  const key = 'minicookies_team_handoff_' + safeTrim(modelId);
  const parsed = readKV<unknown>(key, null);
  const list = Array.isArray(parsed) ? (parsed as HandoffNote[]) : [];
  const note: HandoffNote = {
    id: 'hand-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
    body: safeTrim(body),
    author: safeTrim(author) || 'Team member',
    createdAt: new Date().toISOString(),
  };
  return writeKV(key, [note, ...list].slice(0, 50));
}

/* ---------- Escalations (Stream/Off-Platform Chatter, per model) ---------- */

export interface EscalationRecord {
  id: string;
  channel: 'WhatsApp' | 'Telegram';
  body: string;
  from: string;
  createdAt: string; // ISO
}

export function pushModelEscalation(member: TeamOnboardingRecord, modelId: string, body: string, channel: EscalationRecord['channel']): void {
  const key = 'minicookies_team_escalations_' + safeTrim(modelId);
  const parsed = readKV<unknown>(key, null);
  const list = Array.isArray(parsed) ? (parsed as EscalationRecord[]) : [];
  const record: EscalationRecord = {
    id: 'esc-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
    channel,
    body: safeTrim(body),
    from: safeTrim(member.fullName) || 'Team member',
    createdAt: new Date().toISOString(),
  };
  writeKV(key, [record, ...list].slice(0, 20));
}

export function loadModelEscalations(modelId: string): EscalationRecord[] {
  const parsed = readKV<unknown>('minicookies_team_escalations_' + safeTrim(modelId), null);
  if (!Array.isArray(parsed)) return [];
  return (parsed as EscalationRecord[]).filter((entry) => entry && typeof entry.id === 'string');
}

/* ---------- Hours from booked shifts (schedule_shifts rows) ---------- */

export interface WeekHours {
  label: string;
  hours: number;
  belowMinimum: boolean;
}

export interface HoursSummary {
  thisWeekHours: number;
  lastWeekHours: number;
  recentWeeks: WeekHours[];
  strikes: number;
}

function minutesOf(time: string): number {
  const [h, m] = safeTrim(time).split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function bookingMinutes(start: string, end: string): number {
  const mins = minutesOf(end) - minutesOf(start);
  return mins > 0 ? mins : 0;
}

export function isoDate(date: Date): string {
  return (
    date.getFullYear() +
    '-' +
    String(date.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(date.getDate()).padStart(2, '0')
  );
}

export function hoursSummaryFor(bookings: { date: string; start: string; end: string }[]): HoursSummary {
  const buckets = new Map<string, number>();
  for (const booking of bookings) {
    const iso = safeTrim(booking.date);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) continue;
    const mins = bookingMinutes(booking.start, booking.end);
    if (mins <= 0) continue;
    const weekStart = new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
    weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
    const key = isoDate(weekStart);
    buckets.set(key, (buckets.get(key) ?? 0) + mins);
  }

  const weekStartIso = (offset: number) => {
    const start = new Date();
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7) - offset * 7);
    return isoDate(start);
  };

  const recentWeeks: WeekHours[] = Array.from({ length: 4 }, (_, index) => {
    const hours = Math.round(((buckets.get(weekStartIso(index)) ?? 0) / 60) * 10) / 10;
    return {
      label: index === 0 ? 'This week' : index === 1 ? 'Last week' : 'Week -' + index,
      hours,
      belowMinimum: hours < WEEKLY_HOURS_TARGET,
    };
  });

  return {
    thisWeekHours: recentWeeks[0]?.hours ?? 0,
    lastWeekHours: recentWeeks[1]?.hours ?? 0,
    recentWeeks,
    strikes: recentWeeks.filter((week) => week.belowMinimum).length,
  };
}

/* ---------- Assigned roster ---------- */

export interface AssignedModelSummary {
  id: string;
  stageName: string;
  handle: string;
  stage: string;
  progress: number;
  platforms: string[];
  platformUsernames: Record<string, string>;
  nextShift: { date: string; start: string; end: string } | null;
  weeklyHours: number;
  strikes: number;
  pendingBioRequests: number;
}

export function creatorRowOf(id: string): Record<string, unknown> {
  const row = readTable<Record<string, unknown>>('creators').find(
    (entry) => safeTrim(safeObj(entry).id) === id
  );
  return safeObj(row);
}

function bookingsFor(id: string): { date: string; start: string; end: string }[] {
  return readTable<Record<string, unknown>>('schedule_shifts')
    .map((shift) => safeObj(shift))
    .filter((shift) => safeTrim(shift.creator_id) === id)
    .map((shift) => ({
      date: safeTrim(shift.shift_date),
      start: safeTrim(shift.start_time),
      end: safeTrim(shift.end_time),
    }))
    .filter((shift) => shift.date && shift.start && shift.end);
}

export function buildModelSummary(id: string): AssignedModelSummary {
  const row = creatorRowOf(id);
  const profile = loadProfile(id);
  const onboarding = loadModelOnboarding(id);
  const bookings = bookingsFor(id);
  const hours = hoursSummaryFor(bookings);
  const todayIso = isoDate(new Date());
  const upcoming = bookings
    .filter((booking) => booking.date >= todayIso)
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  const stageName =
    safeTrim(profile.stageName) ||
    safeTrim(onboarding?.stage_name) ||
    safeTrim(row.display_name) ||
    safeTrim(row.name) ||
    (id === SANDBOX_MODEL_ID ? 'Sara (Preview)' : id === SANDBOX_MODEL_ID_2 ? 'Amy (Preview)' : 'Unnamed model');

  return {
    id,
    stageName,
    handle: safeTrim(profile.preferredHandle) || safeTrim(onboarding?.handle) || safeTrim(row.handle),
    stage: safeTrim(row.stage) || 'Pre-Onboarding',
    progress:
      typeof row.onboarding_progress === 'number' && Number.isFinite(row.onboarding_progress)
        ? row.onboarding_progress
        : 0,
    platforms: streamingPlatformsForModel(id),
    platformUsernames: profile.platformUsernames,
    nextShift: upcoming[0] ?? null,
    weeklyHours: hours.thisWeekHours,
    strikes: hours.strikes,
    pendingBioRequests: loadProfileChangeRequests(id).filter((request) => request.status === 'pending').length,
  };
}

export function sandboxAssignedModelIds(memberId: string): string[] {
  const role = memberId.replace('sandbox-team-', '');
  return role === 'personal-coach' || role === 'tech-support'
    ? [SANDBOX_MODEL_ID]
    : [SANDBOX_MODEL_ID, SANDBOX_MODEL_ID_2];
}

export function loadAssignedModelSummaries(member: TeamOnboardingRecord | null): AssignedModelSummary[] {
  if (!member || member.status !== 'approved') return [];
  if (member.id.startsWith('sandbox-team-')) {
    return sandboxAssignedModelIds(member.id).map(buildModelSummary);
  }
  const ids = (member.assignedModels ?? []).map((entry) => safeTrim(entry)).filter(Boolean);
  return ids.map(buildModelSummary);
}

/* Sandbox detail tabs always read the real sandbox preview model's stores so
   the fake second roster card shows the same live (empty) state. */
export function resolveDetailModelId(id: string): string {
  return id === SANDBOX_MODEL_ID_2 ? SANDBOX_MODEL_ID : id;
}

/* ---------- Detail bundle (one model, everything role tabs need) ---------- */

export interface ShiftRow {
  date: string;
  start: string;
  end: string;
  platform: string;
  notes: string;
  status: string;
}

export interface DetailBundle {
  modelId: string;
  profile: ProfileSettings;
  equipment: EquipmentSettings;
  privacy: PrivacySettings;
  metrics: PlatformMetric[];
  revenue: AdminRevenueRow[];
  shifts: ShiftRow[];
  hours: HoursSummary;
  onboarding: ModelOnboardingState | null;
  streamVault: ContentItem[];
  offVault: OffPlatformContentItem[];
  subVault: SubscriptionContentItem[];
  orders: CustomFanOrder[];
  offNotes: ChatterNote[];
  calls: OffPlatformCall[];
  bioRequests: ProfileChangeRequest[];
}

export function loadDetailBundle(rawId: string): DetailBundle {
  const id = resolveDetailModelId(rawId);
  const todayIso = isoDate(new Date());
  const shifts: ShiftRow[] = readTable<Record<string, unknown>>('schedule_shifts')
    .map((shift) => safeObj(shift))
    .filter((shift) => safeTrim(shift.creator_id) === id)
    .map((shift) => ({
      date: safeTrim(shift.shift_date),
      start: safeTrim(shift.start_time),
      end: safeTrim(shift.end_time),
      platform: safeTrim(shift.platform),
      notes: safeTrim(shift.notes),
      status: safeTrim(shift.status),
    }))
    .filter((shift) => shift.date && shift.start && shift.end)
    .sort((a, b) => b.date.localeCompare(a.date));

  return {
    modelId: id,
    profile: loadProfile(id),
    equipment: loadEquipment(id),
    privacy: loadPrivacy(id),
    metrics: loadPlatformMetrics(id),
    revenue: loadAdminRevenueEntries(id),
    shifts,
    hours: hoursSummaryFor(bookingsFor(id)),
    onboarding: loadModelOnboarding(id),
    streamVault: loadStreamContent(id),
    offVault: loadOffContent(id),
    subVault: loadSubContent(id),
    orders: loadSubOrders(id),
    offNotes: loadOffNotes(id),
    calls: loadOffCalls(id),
    bioRequests: loadProfileChangeRequests(id),
  };
}

/* ---------- Derived views over the bundle ---------- */

export interface EarningsRow {
  platform: string;
  gross: number;
  net: number;
}

export function earningsBreakdown(bundle: DetailBundle): EarningsRow[] {
  const rows = new Map<string, EarningsRow>();
  for (const entry of bundle.revenue) {
    const platform = safeTrim(entry.platform) || 'Unspecified';
    const current = rows.get(platform) ?? { platform, gross: 0, net: 0 };
    const gross = Number(entry.gross_usd) || 0;
    current.gross += gross;
    current.net += gross * (1 - (Number(entry.agency_pct) || 0) / 100);
    rows.set(platform, current);
  }
  for (const metric of bundle.metrics) {
    const platform = safeTrim(metric.platform);
    if (!platform || rows.has(platform)) continue;
    if (!metric.gross && !metric.net) continue;
    rows.set(platform, { platform, gross: Number(metric.gross) || 0, net: Number(metric.net) || 0 });
  }
  return [...rows.values()].sort((a, b) => b.gross - a.gross);
}

export interface VipRequestView {
  id: string;
  fanName: string;
  platform: string;
  request: string;
  price: number;
  tier: string;
  dueDate: string;
  completed: boolean;
}

export function vipRequests(bundle: DetailBundle): VipRequestView[] {
  return bundle.orders
    .map((order, index) => ({
      id: order.id ?? 'order-' + index,
      fanName: safeTrim(order.fanName) || 'Unnamed fan',
      platform: safeTrim(order.platform) || '—',
      request: safeTrim(order.request),
      price: Number(order.price) || 0,
      tier: safeTrim(order.tier) || 'VIP',
      dueDate: safeTrim(order.dueDate),
      completed: order.completed === true,
    }))
    .sort((a, b) => Number(a.completed) - Number(b.completed));
}

export function nextUpcomingShift(bundle: DetailBundle): ShiftRow | null {
  const todayIso = isoDate(new Date());
  return (
    bundle.shifts
      .filter((shift) => shift.date >= todayIso)
      .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start))[0] ?? null
  );
}

/* ---------- Formatting (strict dd/mm/yyyy) ---------- */

export function fmtDdMmYyyy(dateIso: string): string {
  const [y, m, d] = safeTrim(dateIso).split('-').map(Number);
  if (!y || !m || !d) return safeTrim(dateIso);
  return String(d).padStart(2, '0') + '/' + String(m).padStart(2, '0') + '/' + y;
}

export function fmtStamp(iso: string): string {
  const value = safeTrim(iso);
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    pad(date.getDate()) + '/' + pad(date.getMonth() + 1) + '/' + date.getFullYear() +
    ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
  );
}

export function fmtTime12(time: string): string {
  const [h, m] = safeTrim(time).split(':').map(Number);
  const hour = h || 0;
  const suffix = hour < 12 ? 'AM' : 'PM';
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return display + ':' + String(m || 0).padStart(2, '0') + ' ' + suffix;
}

export function fmtUsd(value: number): string {
  return '$' + (Number.isFinite(value) ? value : 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
