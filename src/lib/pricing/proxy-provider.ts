import type { FlightQuery, FlightQuote, PriceProvider, StayQuery, StayQuote } from './provider';

/**
 * Live pricing from a server-side proxy that holds the upstream API keys
 * (the app only knows the proxy URL). The proxy contract is two endpoints:
 *
 *   GET /flight?origin=LON&dest=BCN&month=10&nights=3  → { "price": 182 }
 *     typical return economy fare per person, USD
 *   GET /stay?city=BCN&month=10&nights=3               → { "price": 164 }
 *     nightly rate for a mid-range double room, USD, taxes included
 *
 * Any upstream can sit behind it — docs/DATA_SOURCES.md compares the 2026
 * options now that Amadeus Self-Service has shut down. Quotes are cached
 * in-memory per route+month for the session.
 *
 * Any network / upstream failure throws — wrap in `FallbackProvider` so the
 * ranking engine degrades to estimates per-route instead of failing whole.
 */
/** Requests in flight at once, so a full ranking doesn't open hundreds of sockets. */
const MAX_CONCURRENT = 8;
/** A hung proxy costs one timeout, after which FallbackProvider stops asking. */
const TIMEOUT_MS = 4000;

export class ProxyPriceProvider implements PriceProvider {
  readonly name = 'live';
  private cache = new Map<string, Promise<number>>();
  private active = 0;
  private queue: (() => void)[] = [];

  constructor(private readonly proxyBaseUrl: string) {}

  async flightQuote(q: FlightQuery): Promise<FlightQuote> {
    if (q.originCode === q.destinationCode) return { price: 0, source: this.name };
    const price = await this.cached(
      `f:${q.originCode}:${q.destinationCode}:${q.month}:${q.nights}`,
      `/flight?origin=${q.originCode}&dest=${q.destinationCode}&month=${q.month}&nights=${q.nights}`,
    );
    return { price, source: this.name, asOf: new Date().toISOString() };
  }

  async stayQuote(q: StayQuery): Promise<StayQuote> {
    const rooms = Math.max(1, Math.ceil(q.travelers / 2));
    const nightPrice = await this.cached(
      `s:${q.cityCode}:${q.month}`,
      `/stay?city=${q.cityCode}&month=${q.month}&nights=${q.nights}`,
    );
    return { groupTotal: Math.round(nightPrice * q.nights * rooms), rooms, source: this.name };
  }

  private cached(key: string, path: string): Promise<number> {
    let entry = this.cache.get(key);
    if (!entry) {
      entry = this.fetchPrice(path);
      // Don't poison the cache with transient failures.
      entry.catch(() => this.cache.delete(key));
      this.cache.set(key, entry);
    }
    return entry;
  }

  private async fetchPrice(path: string): Promise<number> {
    if (this.active >= MAX_CONCURRENT) await new Promise<void>((go) => this.queue.push(go));
    this.active++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(`${this.proxyBaseUrl}${path}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`pricing proxy ${res.status} for ${path}`);
      const body = (await res.json()) as { price?: number };
      if (typeof body.price !== 'number' || !Number.isFinite(body.price)) {
        throw new Error(`pricing proxy returned no price for ${path}`);
      }
      return body.price;
    } finally {
      clearTimeout(timer);
      this.active--;
      this.queue.shift()?.();
    }
  }
}
