/** Minutes a hall stays busy after a showtime ends, for cleaning. */
export const CLEANUP_MINUTES = 15;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

/** Default ticket price for a hall when the admin does not send one. */
export function defaultPriceForHall(hallName: string): number {
  return hallName === 'Hall 1 · IMAX' ? 15 : 12.5;
}

export function hallCapacity(hall: { rowsCount: number; seatsPerRow: number }): number {
  return hall.rowsCount * hall.seatsPerRow;
}

/** True when `value` is a real calendar date in YYYY-MM-DD form. */
export function isValidCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year === undefined || month === undefined || day === undefined) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** PostgreSQL timestamp string for a local cinema date + time. */
export function toLocalTimestamp(date: string, time: string): string {
  return `${date} ${time}:00`;
}

/**
 * Add minutes to a local wall-clock date + time and return a PostgreSQL
 * timestamp string "YYYY-MM-DD HH:MM:00". UTC maths only, so daylight-saving
 * changes never shift the cinema clock.
 */
export function addMinutesToLocal(date: string, time: string, minutes: number): string {
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  const value = new Date(Date.UTC(year!, month! - 1, day!, hour!, minute! + minutes));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())} ${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}:00`;
}
