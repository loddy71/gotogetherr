import { type FareTable, fareFor, parseFareTable } from './fare-table';
import type { FlightQuery, FlightQuote, PriceProvider, StayQuery, StayQuote } from './provider';

const TIMEOUT_MS = 6000;

/**
 * Real recent fares where the published table has them, estimates everywhere
 * else: missing routes, hotels, and the whole ranking when the table can't be
 * loaded (offline, not published yet, or out of date).
 */
export class FareTableProvider implements PriceProvider {
  readonly name: string;
  private table?: Promise<FareTable | null>;

  constructor(
    private readonly url: string,
    private readonly estimator: PriceProvider,
  ) {
    this.name = `fares+${estimator.name}`;
  }

  async flightQuote(q: FlightQuery): Promise<FlightQuote> {
    const [table, estimate] = await Promise.all([this.load(), this.estimator.flightQuote(q)]);
    if (!table || q.originCode === q.destinationCode) return estimate;
    const price = fareFor(table, q.originCode, q.destinationCode, q.month);
    if (price === null) {
      return { ...estimate, price: Math.round(estimate.price * table.estimateScale) };
    }
    return { price, source: 'live', asOf: table.fetchedAt };
  }

  stayQuote(q: StayQuery): Promise<StayQuote> {
    return this.estimator.stayQuote(q);
  }

  /** One download per session, shared by every quote. */
  private load(): Promise<FareTable | null> {
    this.table ??= this.download().catch(() => null);
    return this.table;
  }

  private async download(): Promise<FareTable | null> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(this.url, { signal: controller.signal });
      return res.ok ? parseFareTable(await res.json()) : null;
    } finally {
      clearTimeout(timer);
    }
  }
}
