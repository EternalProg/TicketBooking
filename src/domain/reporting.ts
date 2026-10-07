// Pure reporting helpers (Phase 6). No DB access here — every function is
// deterministic and directly unit-testable. Cancelled bookings are always
// excluded upstream: callers must pass CONFIRMED rows only.

/** Occupancy >= this value marks an event as high-demand. */
export const HIGH_OCCUPANCY_THRESHOLD = 0.8;
/** Occupancy strictly below this value marks an event as low-demand. */
export const LOW_OCCUPANCY_THRESHOLD = 0.3;

export type DemandBand = "HIGH" | "MEDIUM" | "LOW";

export interface MonthlyRowInput {
  createdAt: Date | string;
  quantity: number;
  totalPrice: number;
}

export interface MonthlyBucket {
  /** Calendar month in YYYY-MM format (UTC). */
  month: string;
  bookings: number;
  tickets: number;
  revenue: number;
}

/** Share of sold tickets (0..1, uncapped). total = 0 yields 0 (no division). */
export function occupancy(soldTickets: number, totalTickets: number): number {
  if (totalTickets <= 0) return 0;
  return soldTickets / totalTickets;
}

/** Classify an occupancy ratio into a demand band. */
export function demandBand(value: number): DemandBand {
  if (value >= HIGH_OCCUPANCY_THRESHOLD) return "HIGH";
  if (value < LOW_OCCUPANCY_THRESHOLD) return "LOW";
  return "MEDIUM";
}

function monthKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function shiftMonth(base: Date, offset: number): string {
  const shifted = new Date(
    Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + offset, 1),
  );
  return monthKey(shifted);
}

/**
 * Aggregate booking rows into ascending YYYY-MM buckets.
 * When `months` is given, covers the last N months including the month of
 * `now`, zero-filling months without bookings. Otherwise buckets only the
 * months present in the rows.
 */
export function bucketByMonth(
  rows: MonthlyRowInput[],
  months?: number,
  now: Date = new Date(),
): MonthlyBucket[] {
  const totals = new Map<
    string,
    { bookings: number; tickets: number; revenue: number }
  >();

  const ensure = (key: string) => {
    let entry = totals.get(key);
    if (!entry) {
      entry = { bookings: 0, tickets: 0, revenue: 0 };
      totals.set(key, entry);
    }
    return entry;
  };

  // Pre-filled window keys. Rows outside this window must be ignored so old
  // bookings cannot leak extra buckets into the result (length stays == months).
  let window: Set<string> | undefined;
  if (months !== undefined) {
    window = new Set<string>();
    for (let offset = months - 1; offset >= 0; offset -= 1) {
      const key = shiftMonth(now, -offset);
      window.add(key);
      ensure(key);
    }
  }

  for (const row of rows) {
    const createdAt =
      row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt);
    const key = monthKey(createdAt);
    if (window !== undefined && !window.has(key)) continue;
    const entry = ensure(key);
    entry.bookings += 1;
    entry.tickets += row.quantity;
    entry.revenue += row.totalPrice;
  }

  return [...totals.entries()]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([month, entry]) => ({ month, ...entry }));
}
