import { isoDate, suggestedDates } from '@/lib/booking';

/**
 * Recent real fares for every route the app can rank, published next to the
 * web app as one small JSON file. `scripts/fetch-fares.ts` builds it on a
 * schedule (see docs/DATA_SOURCES.md), so the upstream API token never
 * reaches the client and a full ranking costs a single request.
 */
export type FareTable = {
  /** When the fares were fetched, ISO 8601. */
  fetchedAt: string;
  /**
   * Median of recent fare ÷ estimate. Recent fares are the lowest found, the
   * estimator models typical ones, so estimates that fill gaps are scaled by
   * this. Otherwise a city would rank worse just for having no recent fare.
   */
  estimateScale: number;
  /** Departure months covered, "YYYY-MM". */
  months: string[];
  /** "LON-BCN" → lowest return fare per month in USD, aligned with `months`. */
  fares: Record<string, (number | null)[]>;
};

/** Past this age the fares no longer count as live, and the app goes back to estimates. */
export const FARE_MAX_AGE_MS = 3 * 86_400_000;

export const routeKey = (origin: string, destination: string) => `${origin}-${destination}`;

/** The calendar month ("YYYY-MM") a trip month means: the one its suggested dates fall in. */
export function departureMonth(month: number, today = new Date()): string {
  return isoDate(suggestedDates(month, 1, today).depart).slice(0, 7);
}

export function fareFor(
  table: FareTable,
  origin: string,
  destination: string,
  month: number,
  today = new Date(),
): number | null {
  const i = table.months.indexOf(departureMonth(month, today));
  return i < 0 ? null : (table.fares[routeKey(origin, destination)]?.[i] ?? null);
}

/** Checks a downloaded table; null when it is malformed or too old to call live. */
export function parseFareTable(raw: unknown, now = Date.now()): FareTable | null {
  const t = raw as Partial<FareTable> | null;
  if (!t || typeof t !== 'object') return null;
  if (typeof t.fetchedAt !== 'string' || !Array.isArray(t.months)) return null;
  if (!t.fares || typeof t.fares !== 'object') return null;
  if (typeof t.estimateScale !== 'number' || !(t.estimateScale > 0)) return null;
  const age = now - Date.parse(t.fetchedAt);
  // The negated form also rejects NaN; a device clock may run an hour behind.
  if (!(age <= FARE_MAX_AGE_MS && age > -3_600_000)) return null;
  return t as FareTable;
}

/** One offer from the Aviasales Data API (`/aviasales/v3/grouped_prices`). */
type Offer = { price?: unknown; departure_at?: unknown; return_at?: unknown };

/** Lowest return fare per departure month. One-way offers are dropped. */
export function lowestReturnFares(data: unknown): Map<string, number> {
  const lowest = new Map<string, number>();
  if (!data || typeof data !== 'object') return lowest;
  for (const offer of Object.values(data) as (Offer | null)[]) {
    if (!offer || typeof offer.departure_at !== 'string') continue;
    if (typeof offer.return_at !== 'string' || !offer.return_at) continue;
    const price = Number(offer.price);
    if (!Number.isFinite(price) || price <= 0) continue;
    const month = offer.departure_at.slice(0, 7);
    lowest.set(month, Math.min(price, lowest.get(month) ?? Infinity));
  }
  return lowest;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
