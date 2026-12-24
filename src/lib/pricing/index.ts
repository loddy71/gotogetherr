import { FallbackProvider } from './fallback-provider';
import { FareTableProvider } from './fare-table-provider';
import { MockPriceProvider } from './mock-provider';
import type { PriceProvider } from './provider';
import { ProxyPriceProvider } from './proxy-provider';

export * from './provider';

/**
 * Flights use the fare table published with the web app, with estimates
 * filling any gaps (see fare-table-provider.ts). Set
 * EXPO_PUBLIC_PRICE_PROXY_URL to use a pricing proxy instead (contract in
 * proxy-provider.ts).
 */
const proxyUrl = process.env.EXPO_PUBLIC_PRICE_PROXY_URL;

// Not Platform.OS: `npm run check:data` loads this outside React Native.
const isWeb = typeof document !== 'undefined';
const siteUrl = isWeb
  ? (process.env.EXPO_PUBLIC_BASE_URL ?? '')
  : process.env.EXPO_PUBLIC_WEB_URL;

const estimator = new MockPriceProvider();
const published: PriceProvider =
  siteUrl === undefined ? estimator : new FareTableProvider(`${siteUrl}/live-fares.json`, estimator);

const provider: PriceProvider = proxyUrl
  ? new FallbackProvider(new ProxyPriceProvider(proxyUrl), estimator)
  : published;

export function getPriceProvider(): PriceProvider {
  return provider;
}

/**
 * For comparing all 12 months: the table answers that from one download, but
 * a proxy would need 12 × 50 × travelers calls, so there it's estimates.
 */
export function getBulkPriceProvider(): PriceProvider {
  return proxyUrl ? estimator : published;
}
