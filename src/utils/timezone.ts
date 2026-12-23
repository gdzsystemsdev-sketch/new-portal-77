/* Shared timezone utility — built-in Intl.DateTimeFormat only, no packages,
   no network. Stream times are stored as UTC ISO stamps under the hood while
   the UI keeps showing plain local dd/mm/yyyy times. */

/* "America/New_York" -> "New York", "Europe/London" -> "London". */
export function getShortZoneLabel(ianaTz: string): string {
  const tz = resolveTimezone(ianaTz);
  if (tz === 'UTC') return 'UTC';
  const city = tz.split('/').pop() ?? tz;
  return city.replace(/_/g, ' ');
}

/* The device's IANA timezone. */
export function getDefaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/* Any stored tz value resolves to a valid IANA zone, falling back to the
   device default when unset or unrecognized. */
export function resolveTimezone(value: unknown): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (raw && isValidTimeZone(raw)) return raw;
  return getDefaultTimezone();
}

/* Minutes that tz's wall clock is ahead of UTC at the given instant. */
function zoneOffsetMinutes(instant: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const map: Record<string, string> = {};
  for (const part of parts) map[part.type] = part.value;
  const asUtc = Date.UTC(
    Number(map.year),
    Number(map.month) - 1,
    Number(map.day),
    Number(map.hour),
    Number(map.minute),
    Number(map.second)
  );
  return (asUtc - instant.getTime()) / 60_000;
}

/* Local wall-clock "yyyy-mm-dd" + "HH:mm" in ianaTz -> UTC ISO-8601 string.
   DST-safe: the offset is resolved by iteration so spring/fall transitions
   land on the correct instant. Returns '' for invalid input. */
export function toUtcIso(dateStr: string, timeStr: string, ianaTz: string): string {
  const date = typeof dateStr === 'string' ? dateStr.trim() : '';
  const time = typeof timeStr === 'string' ? timeStr.trim() : '';
  const dateMatch = date.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const timeMatch = time.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!dateMatch || !timeMatch) return '';
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = Number(timeMatch[3] ?? '0');
  if (month < 1 || month > 12 || day < 1 || day > 31) return '';
  if (hour > 23 || minute > 59 || second > 59) return '';
  const tz = resolveTimezone(ianaTz);

  const wallAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  let guess = wallAsUtc;
  for (let i = 0; i < 2; i++) {
    guess = wallAsUtc - zoneOffsetMinutes(new Date(guess), tz) * 60_000;
  }
  return new Date(guess).toISOString();
}

/* UTC ISO-8601 instant -> the wall clock in ianaTz. Dates are strictly
   dd/mm/yyyy; dayKey is the sortable "YYYY-MM-DD" for grouping/ranges. */
export function formatInTimezone(
  utcIso: string,
  ianaTz: string
): { date: string; time: string; dayKey: string } {
  const raw = typeof utcIso === 'string' ? utcIso.trim() : '';
  const ms = raw ? Date.parse(raw) : NaN;
  if (!Number.isFinite(ms)) return { date: '', time: '', dayKey: '' };
  const tz = resolveTimezone(ianaTz);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(ms));
  const map: Record<string, string> = {};
  for (const part of parts) map[part.type] = part.value;
  return {
    date: `${map.day}/${map.month}/${map.year}`,
    time: `${map.hour}:${map.minute}`,
    dayKey: `${map.year}-${map.month}-${map.day}`,
  };
}
