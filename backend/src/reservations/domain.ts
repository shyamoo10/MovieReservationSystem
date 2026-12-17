/** Most seats a single booking may hold (same limit as the seat page). */
export const MAX_SEATS_PER_BOOKING = 8;

/** Seat row names for a hall: 4 rows -> A, B, C, D. */
export function seatRows(rowsCount: number): string[] {
  return Array.from({ length: rowsCount }, (_, index) => String.fromCharCode(65 + index));
}

/** Every seat label in a hall: row letter + seat number, e.g. "A1" ... "D10". */
export function seatLabelsFor(rows: string[], seatsPerRow: number): string[] {
  return rows.flatMap((row) =>
    Array.from({ length: seatsPerRow }, (_, index) => `${row}${index + 1}`),
  );
}

function splitLabel(label: string): [string, number] {
  const match = /^([A-Z]+)(\d+)$/.exec(label);
  if (!match) return [label, 0];
  return [match[1]!, Number(match[2])];
}

/** Sort seat labels by row letter, then by seat number (A2 before A10). */
export function compareSeatLabels(a: string, b: string): number {
  const [rowA, numberA] = splitLabel(a);
  const [rowB, numberB] = splitLabel(b);
  return rowA.localeCompare(rowB) || numberA - numberB;
}
