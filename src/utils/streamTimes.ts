/* Stream-time localization shared by Model Schedule and Team Schedule.
   Bookings saved through these pages carry UTC ISO stamps (computed from the
   model's own timezone at save time); viewers see every stamp rendered in
   their own timezone via Intl. Rows without stamps fall back to their stored
   local fields untouched — no offset math is ever invented here. */

import { formatInTimezone, toUtcIso } from '@/utils/timezone';

export interface UtcStampedStreamFields {
  /** Stored local "yyyy-mm-dd" wall-clock date. */
  date: string;
  /** Stored local "HH:mm" times. */
  start: string;
  end: string;
  /** Optional UTC ISO-8601 stamps. */
  startUtc?: string;
  endUtc?: string;
}

export interface LocalizedStreamTime {
  /** "YYYY-MM-DD" of the stream start in the viewer's timezone — calendar grouping key. */
  dayKey: string;
  /** Strict "dd/mm/yyyy" in the viewer's timezone. */
  date: string;
  /** "H:mm" in the viewer's timezone. */
  start: string;
  end: string;
  /** Minutes between start and end — real elapsed time from UTC stamps when available. */
  durationMinutes: number;
  /** Sortable "dayKeyTHH:mm" for ordering within a day. */
  sortKey: string;
  /** True when rendered from UTC stamps in the viewer's timezone. */
  fromUtc: boolean;
}

function ddmmyyyy(dateIso: string): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  if (!y || !m || !d) return dateIso;
  return String(d).padStart(2, '0') + '/' + String(m).padStart(2, '0') + '/' + String(y).padStart(4, '0');
}

function sortKeyOf(dayKey: string, time: string): string {
  const [h, m] = time.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return dayKey + 'T99:99';
  return dayKey + 'T' + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

function fallbackDurationMinutes(start: string, end: string): number {
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const startMin = (sh || 0) * 60 + (sm || 0);
  let endMin = (eh || 0) * 60 + (em || 0);
  if (endMin <= startMin) endMin += 24 * 60;
  return endMin - startMin;
}

/* Local "yyyy-mm-dd" + "HH:mm" in the model's own timezone -> UTC stamps.
   Empty strings when either value is invalid (nothing is stored then). */
export function computeUtcStamps(
  date: string,
  start: string,
  end: string,
  modelTz: string
): { startUtc: string; endUtc: string } {
  return {
    startUtc: toUtcIso(date, start, modelTz),
    endUtc: toUtcIso(date, end, modelTz),
  };
}

/* Renders one stream in the viewer's timezone. With UTC stamps: converted
   dd/mm/yyyy date, times and elapsed duration. Without: the stored local
   fields pass through unchanged. */
export function localizeStreamTime(
  fields: UtcStampedStreamFields,
  viewerTz: string
): LocalizedStreamTime {
  const startUtc = typeof fields.startUtc === 'string' ? fields.startUtc.trim() : '';
  const endUtc = typeof fields.endUtc === 'string' ? fields.endUtc.trim() : '';
  if (startUtc && endUtc) {
    const s = formatInTimezone(startUtc, viewerTz);
    const e = formatInTimezone(endUtc, viewerTz);
    if (s.dayKey && e.time) {
      const ms = Date.parse(endUtc) - Date.parse(startUtc);
      let minutes = Math.round(ms / 60_000);
      if (minutes <= 0) minutes += 24 * 60;
      return {
        dayKey: s.dayKey,
        date: s.date,
        start: s.time,
        end: e.time,
        durationMinutes: minutes,
        sortKey: sortKeyOf(s.dayKey, s.time),
        fromUtc: true,
      };
    }
  }
  return {
    dayKey: fields.date,
    date: ddmmyyyy(fields.date),
    start: fields.start,
    end: fields.end,
    durationMinutes: fallbackDurationMinutes(fields.start, fields.end),
    sortKey: sortKeyOf(fields.date, fields.start),
    fromUtc: false,
  };
}
