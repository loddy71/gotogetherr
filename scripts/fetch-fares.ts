/// <reference types="node" />
/**
 * Builds the live fare table the app reads (src/lib/pricing/fare-table.ts).
 *
 *   TRAVELPAYOUTS_TOKEN=… npm run fetch:fares -- dist/live-fares.json
 *
 * Asks the Travelpayouts (Aviasales) Data API for the lowest return fare per
 * month on every route between the app's cities, about 2,450 requests, paced
 * under the API's limit of 600 a minute: roughly 5 to 10 minutes.
 *
 * PUBLISHED_FARES_URL points at the table already live. It is reused when it
 * is only a few hours old, or when fetching fails, so a deploy never drops
 * the live prices. This never fails a deploy: with no token and no published
 * table it writes nothing and the app shows estimates.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { CITIES } from '@/lib/data/cities';
import { type FareTable, lowestReturnFares, median, parseFareTable, routeKey } from '@/lib/pricing/fare-table';
import { MockPriceProvider } from '@/lib/pricing/mock-provider';

const API = process.env.TRAVELPAYOUTS_API ?? 'https://api.travelpayouts.com';
const TOKEN = process.env.TRAVELPAYOUTS_TOKEN;
const PUBLISHED = process.env.PUBLISHED_FARES_URL;
const OUT = process.argv[2] ?? 'dist/live-fares.json';

/** Scheduled runs are 6 h apart; a push in between reuses their fares. */
const REUSE_MS = 5 * 3_600_000;
/** 120 ms between requests is 500 a minute. */
const PACE_MS = Number(process.env.FARES_PACE_MS ?? 120);
const WORKERS = 12;
/** Fewer fares than this means something is wrong upstream. */
const MIN_FARES = 200;
/** Fares this far from the estimate are bad data, not bargains. */
const PLAUSIBLE = [0.1, 4] as const;
const TRIP_DAYS = { min: '2', max: '14' };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const warn = (message: string) => console.log(`::warning::${message}`);

class BadToken extends Error {}

let nextSlot = 0;
async function pace() {
  const now = Date.now();
  nextSlot = Math.max(now, nextSlot + PACE_MS);
  await sleep(nextSlot - now);
}

async function request(origin: string, destination: string, market?: string): Promise<Map<string, number>> {
  const params = new URLSearchParams({
    origin,
    destination,
    group_by: 'month',
    currency: 'usd',
    min_trip_duration: TRIP_DAYS.min,
    max_trip_duration: TRIP_DAYS.max,
    ...(market ? { market } : {}),
  });
  for (let attempt = 0; ; attempt++) {
    await pace();
    try {
      const res = await fetch(`${API}/aviasales/v3/grouped_prices?${params}`, {
        headers: { 'X-Access-Token': TOKEN! },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 401 || res.status === 403) throw new BadToken(`HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { success?: boolean; data?: unknown; error?: unknown };
      if (!body.success) throw new Error(`API error: ${JSON.stringify(body.error)}`);
      return lowestReturnFares(body.data);
    } catch (e) {
      if (e instanceof BadToken || attempt >= 2) throw e;
      await sleep(2000 * (attempt + 1));
    }
  }
}

async function fetchTable(): Promise<FareTable> {
  const now = new Date();
  // A trip month can mean this month or up to a year ahead.
  const months = Array.from({ length: 13 }, (_, i) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1)).toISOString().slice(0, 7),
  );
  const queue = CITIES.flatMap((a) => CITIES.filter((b) => b !== a).map((b) => [a.code, b.code] as const));
  const total = queue.length;
  const estimator = new MockPriceProvider();
  const fares: FareTable['fares'] = {};
  const ratios: number[] = [];
  let failed = 0;
  let answered = 0;
  let implausible = 0;
  let lastError = '';

  const worker = async () => {
    for (let route = queue.shift(); route; route = queue.shift()) {
      const [originCode, destinationCode] = route;
      try {
        // The API picks the market from the origin; the US one fills blanks.
        let found = await request(originCode, destinationCode);
        if (!found.size) found = await request(originCode, destinationCode, 'us');
        answered++;
        const row = await Promise.all(
          months.map(async (m) => {
            const price = found.get(m);
            if (price === undefined) return null;
            const estimate = await estimator.flightQuote({
              originCode,
              destinationCode,
              month: Number(m.slice(5)),
              nights: 3,
            });
            const ratio = price / estimate.price;
            if (ratio < PLAUSIBLE[0] || ratio > PLAUSIBLE[1]) {
              implausible++;
              return null;
            }
            ratios.push(ratio);
            return Math.round(price);
          }),
        );
        if (row.some((p) => p !== null)) fares[routeKey(originCode, destinationCode)] = row;
      } catch (e) {
        if (e instanceof BadToken) throw e;
        failed++;
        lastError = (e as Error).message;
        // An outage: stop instead of retrying two thousand routes.
        if (!answered && failed >= WORKERS * 2) throw new Error(lastError);
      }
    }
  };
  await Promise.all(Array.from({ length: WORKERS }, worker));

  console.log(
    `${ratios.length} fares on ${Object.keys(fares).length} of ${total} routes; ` +
      `${failed} routes failed${lastError ? ` (last: ${lastError})` : ''}, ${implausible} implausible fares dropped.`,
  );
  if (ratios.length < MIN_FARES) throw new Error(`only ${ratios.length} fares found`);
  const estimateScale = Math.round(median(ratios) * 1000) / 1000;
  console.log(`Median recent fare is ${estimateScale} × the estimate.`);
  return { fetchedAt: now.toISOString(), estimateScale, months, fares };
}

async function publishedTable(): Promise<FareTable | null> {
  if (!PUBLISHED) return null;
  try {
    const res = await fetch(PUBLISHED, { signal: AbortSignal.timeout(15_000) });
    return res.ok ? parseFareTable(await res.json()) : null;
  } catch {
    return null;
  }
}

function write(table: FareTable) {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(table));
  console.log(`Wrote ${OUT}, fares fetched ${table.fetchedAt}.`);
}

async function main() {
  const published = await publishedTable();
  if (published && Date.now() - Date.parse(published.fetchedAt) < REUSE_MS) return write(published);
  if (!TOKEN) {
    warn('TRAVELPAYOUTS_TOKEN is not set, so no new fares were fetched.');
  } else {
    try {
      return write(await fetchTable());
    } catch (e) {
      warn(`Could not fetch live fares: ${(e as Error).message}`);
    }
  }
  if (published) return write(published);
  warn('No live fares to publish. The app will show estimates.');
}

// Exit explicitly: after a rejected token, other workers may still be waiting.
main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
