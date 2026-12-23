import { supabase } from '@/lib/supabase';
import type { CategoryKey } from '@/lib/statistics';

export const SHIFT_STATUSES = ['Scheduled', 'Completed', 'Missed'] as const;
export type ShiftStatus = (typeof SHIFT_STATUSES)[number];

export const CATEGORY_TITLE: Record<CategoryKey, string> = {
  streaming: 'Streaming',
  off_platform: 'Off-Platform',
  subscription: 'Subscription',
};

export const CATEGORY_DOT_CLASS: Record<CategoryKey, string> = {
  streaming: 'bg-[#FF1493]',
  off_platform: 'bg-sky-400',
  subscription: 'bg-emerald-400',
};

export const CATEGORY_BLOCK_CLASS: Record<CategoryKey, string> = {
  streaming: 'border-[#FF1493]/50 bg-[#FF1493]/10 hover:border-[#FF1493]',
  off_platform: 'border-sky-400/40 bg-sky-400/10 hover:border-sky-400',
  subscription: 'border-emerald-400/40 bg-emerald-400/10 hover:border-emerald-400',
};

export const STATUS_PILL_CLASS: Record<ShiftStatus, string> = {
  Scheduled: 'border-[#FF1493]/30 bg-[#FF1493]/10 text-[#FF1493]',
  Completed: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  Missed: 'border-red-400/30 bg-red-400/10 text-red-300',
};

export type AssignmentStatus = 'confirmed' | 'needs_cover' | 'unassigned';

/* Future-ready team assignment attached to a stream (the single parent
   record). Auto-assignment and cover logic write onto this field later. */
export interface StreamAssignment {
  role: string;
  assignedMemberId: string | null;
  status: AssignmentStatus;
  extraHours?: number;
}

export interface Shift {
  id: string;
  creator_id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  category: CategoryKey;
  platform: string;
  notes: string;
  status: ShiftStatus;
  assignments?: StreamAssignment[];
  created_at: string;
  updated_at: string;
}

export function assignmentsOf(shift: Pick<Shift, 'assignments'>): StreamAssignment[] {
  return Array.isArray(shift.assignments) ? shift.assignments : [];
}

export interface NewShiftInput {
  creator_id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  category: CategoryKey;
  platform: string;
  notes: string;
  status: ShiftStatus;
}

export async function loadShifts(): Promise<Shift[]> {
  const { data, error } = await supabase
    .from('schedule_shifts')
    .select('*')
    .order('shift_date', { ascending: true })
    .order('start_time', { ascending: true });
  if (error || !data) return [];
  return data as Shift[];
}

export async function insertShift(input: NewShiftInput): Promise<Shift | null> {
  const { data, error } = await supabase.from('schedule_shifts').insert(input).select().single();
  if (error || !data) return null;
  return data as Shift;
}

export async function updateShift(id: string, patch: Partial<NewShiftInput>): Promise<Shift | null> {
  const { data, error } = await supabase
    .from('schedule_shifts')
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select()
    .single();
  if (error || !data) return null;
  return data as Shift;
}

export async function deleteShift(id: string): Promise<boolean> {
  const { error } = await supabase.from('schedule_shifts').delete().eq('id', id);
  return !error;
}

export function isoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function startOfWeek(date: Date): Date {
  const next = new Date(date);
  const day = (next.getDay() + 6) % 7;
  next.setDate(next.getDate() - day);
  return next;
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function weekDays(weekStart: Date): Date[] {
  return Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
}

export function durationMinutes(shift: Pick<Shift, 'start_time' | 'end_time'>): number {
  const [sh, sm] = shift.start_time.split(':').map(Number);
  const [eh, em] = shift.end_time.split(':').map(Number);
  const start = (sh || 0) * 60 + (sm || 0);
  let end = (eh || 0) * 60 + (em || 0);
  if (end <= start) end += 24 * 60;
  return end - start;
}

export function fmtDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return m + 'm';
  if (m === 0) return h + 'h';
  return h + 'h ' + m + 'm';
}

export function fmtWeekRange(weekStart: Date): string {
  const end = addDays(weekStart, 6);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return months[weekStart.getMonth()] + ' ' + weekStart.getDate() + ' – ' + months[end.getMonth()] + ' ' + end.getDate();
}

/* ---------- Schedule range views (day / week / month / custom) ---------- */

export type ScheduleView = 'day' | 'week' | 'month' | 'custom';

export interface ScheduleRange {
  startIso: string;
  endIso: string;
  view: ScheduleView;
}

export function startOfMonthIso(date: Date): string {
  return isoDate(date).slice(0, 8) + '01';
}

export function endOfMonthIso(date: Date): string {
  const y = date.getFullYear();
  const m = date.getMonth();
  const last = new Date(y, m + 1, 0).getDate();
  return (
    y + '-' + String(m + 1).padStart(2, '0') + '-' + String(last).padStart(2, '0')
  );
}

/* A specific ISO date → that date's containing week (Monday start). */
export function weekStartOfIso(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const date = new Date(y || 1970, (m || 1) - 1, d || 1);
  return isoDate(startOfWeek(date));
}

/* Days to render for the current view: single day, the 7-day week, or the
   full calendar month (padded to full weeks so the grid stays square). */
export function viewDays(range: ScheduleRange): Date[] {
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

export function rangeLabel(range: ScheduleRange): string {
  if (range.view === 'day') return fmtDmY(range.startIso);
  return fmtDmY(range.startIso) + ' – ' + fmtDmY(range.endIso);
}

/* User-visible dates are strict dd/mm/yyyy (shifts store ISO yyyy-mm-dd). */
export function fmtDmY(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) return dateIso;
  return String(d).padStart(2, '0') + '/' + String(m).padStart(2, '0') + '/' + y;
}

export function fmtTime(time: string): string {
  const [h, m] = time.split(':').map(Number);
  const hour = h || 0;
  const suffix = hour < 12 ? 'AM' : 'PM';
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return display + ':' + String(m || 0).padStart(2, '0') + ' ' + suffix;
}
