// Formatting helpers. Dates are calendar dates ("YYYY-MM-DD") with no timezone,
// so they are parsed by their parts and never with `new Date(isoString)`.

export function parseISODate(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function formatDatePart(isoDate, options) {
  return new Intl.DateTimeFormat(undefined, options).format(parseISODate(isoDate));
}

export function formatDateChip(isoDate) {
  const date = parseISODate(isoDate);
  return {
    weekday: new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(date),
    day: new Intl.DateTimeFormat(undefined, { day: 'numeric' }).format(date),
    month: new Intl.DateTimeFormat(undefined, { month: 'short' }).format(date),
  };
}

export function formatLongDate(isoDate) {
  return formatDatePart(isoDate, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

export function formatShortDate(isoDate) {
  return formatDatePart(isoDate, { weekday: 'short', day: 'numeric', month: 'short' });
}

// "18:45" -> "6:45 PM" in the user's locale.
export function formatTime(time) {
  const [hours, minutes] = time.split(':').map(Number);
  const date = new Date(2000, 0, 1, hours, minutes);
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

// A showtime is past once its start time has arrived (cinema-local time).
export function isShowtimePast(showtime) {
  if (!showtime?.date || !showtime?.startTime) return false;
  const [hours, minutes] = showtime.startTime.split(':').map(Number);
  const start = parseISODate(showtime.date);
  start.setHours(hours, minutes, 0, 0);
  return start.getTime() <= Date.now();
}

export function formatDateTime(isoTimestamp) {
  if (!isoTimestamp) return '';
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function formatDuration(minutes) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (!hours) return `${rest}m`;
  return rest ? `${hours}h ${rest}m` : `${hours}h`;
}

const priceFormatter = new Intl.NumberFormat(undefined, {
  style: 'currency',
  currency: 'USD',
});

export function formatPrice(value) {
  return priceFormatter.format(value);
}

export function initialsOf(title) {
  return title
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0].toUpperCase())
    .join('');
}
