import { FX } from '@/lib/data/fx';
import { monthName } from '@/lib/format';

/**
 * Display currencies. Every price is computed and stored in US dollars;
 * conversion happens only when a figure is rendered (see docs/BRAINSTORM.md,
 * v1.2). Rates are a dated ECB snapshot in src/lib/data/fx.ts.
 *
 * Symbols are fixed here rather than taken from Intl so web, iOS and Android
 * print the same thing. Letter symbols (CHF, SEK…) get a thin gap; "kr" is
 * avoided because it means three different currencies.
 */

export type CurrencyCode = string;

export type Currency = {
  code: CurrencyCode;
  /** Name in a sentence: "Show prices in euros". */
  name: string;
  /** Name in a list, when the short one is ambiguous: "British pounds". */
  label?: string;
  symbol: string;
  /** Countries (as spelled in src/lib/data/cities.ts) that use it. */
  countries?: string[];
};

export const CURRENCIES: Currency[] = [
  { code: 'USD', name: 'US dollars', symbol: '$', countries: ['United States'] },
  {
    code: 'EUR',
    name: 'euros', label: 'Euros',
    symbol: '€',
    countries: ['Austria', 'France', 'Germany', 'Greece', 'Ireland', 'Italy', 'Netherlands', 'Portugal', 'Spain'],
  },
  { code: 'GBP', name: 'pounds', label: 'British pounds', symbol: '£', countries: ['United Kingdom'] },
  { code: 'CAD', name: 'Canadian dollars', symbol: 'CA$', countries: ['Canada'] },
  { code: 'AUD', name: 'Australian dollars', symbol: 'A$', countries: ['Australia'] },
  { code: 'NZD', name: 'New Zealand dollars', symbol: 'NZ$' },
  { code: 'JPY', name: 'yen', label: 'Japanese yen', symbol: '¥', countries: ['Japan'] },
  { code: 'KRW', name: 'won', label: 'South Korean won', symbol: '₩', countries: ['South Korea'] },
  { code: 'CNY', name: 'yuan', label: 'Chinese yuan', symbol: 'CN¥' },
  { code: 'HKD', name: 'Hong Kong dollars', symbol: 'HK$', countries: ['Hong Kong'] },
  { code: 'SGD', name: 'Singapore dollars', symbol: 'S$', countries: ['Singapore'] },
  { code: 'INR', name: 'rupees', label: 'Indian rupees', symbol: '₹', countries: ['India'] },
  { code: 'IDR', name: 'rupiah', label: 'Indonesian rupiah', symbol: 'Rp', countries: ['Indonesia'] },
  { code: 'THB', name: 'baht', label: 'Thai baht', symbol: '฿', countries: ['Thailand'] },
  { code: 'AED', name: 'dirhams', label: 'UAE dirhams', symbol: 'AED', countries: ['United Arab Emirates'] },
  { code: 'QAR', name: 'riyals', label: 'Qatari riyals', symbol: 'QAR', countries: ['Qatar'] },
  { code: 'TRY', name: 'lira', label: 'Turkish lira', symbol: '₺', countries: ['Türkiye'] },
  { code: 'CHF', name: 'Swiss francs', symbol: 'CHF' },
  { code: 'SEK', name: 'Swedish kronor', symbol: 'SEK', countries: ['Sweden'] },
  { code: 'NOK', name: 'Norwegian kroner', symbol: 'NOK' },
  { code: 'DKK', name: 'Danish kroner', symbol: 'DKK', countries: ['Denmark'] },
  { code: 'ISK', name: 'Icelandic krónur', symbol: 'ISK', countries: ['Iceland'] },
  { code: 'PLN', name: 'złoty', label: 'Polish złoty', symbol: 'PLN', countries: ['Poland'] },
  { code: 'CZK', name: 'Czech koruna', symbol: 'CZK', countries: ['Czechia'] },
  { code: 'HUF', name: 'forints', label: 'Hungarian forints', symbol: 'HUF', countries: ['Hungary'] },
  { code: 'MXN', name: 'Mexican pesos', symbol: 'MX$', countries: ['Mexico'] },
  { code: 'BRL', name: 'reais', label: 'Brazilian reais', symbol: 'R$', countries: ['Brazil'] },
  { code: 'ZAR', name: 'rand', label: 'South African rand', symbol: 'R', countries: ['South Africa'] },
];

const BY_CODE = new Map(CURRENCIES.map((c) => [c.code, c]));
const BY_COUNTRY = new Map(CURRENCIES.flatMap((c) => (c.countries ?? []).map((n) => [n, c] as const)));

export const DEFAULT_CURRENCY: CurrencyCode = 'USD';

export function isCurrencyCode(code: unknown): code is CurrencyCode {
  return typeof code === 'string' && BY_CODE.has(code) && !!FX.perUsd[code];
}

export function getCurrency(code: CurrencyCode): Currency {
  return BY_CODE.get(code) ?? BY_CODE.get(DEFAULT_CURRENCY)!;
}

/**
 * The currency people in a country are paid in, when we carry it. Argentina,
 * Colombia, Peru and Morocco are left out: the ECB doesn't publish them and
 * their rates move too fast for a dated snapshot.
 */
export function currencyForCountry(country: string): Currency | undefined {
  return BY_COUNTRY.get(country);
}

export function rateFor(code: CurrencyCode): number {
  return FX.perUsd[code] ?? 1;
}

export const fromUsd = (usd: number, code: CurrencyCode) => usd * rateFor(code);
export const toUsd = (amount: number, code: CurrencyCode) => amount / rateFor(code);

/**
 * Rounding step for an estimate: the largest power of ten worth no more than
 * about a dollar. $1 · €1 · ¥100 · ₩1,000 · Rp10,000. Estimates are ±30%, so
 * printing ¥64,237 would be fake precision.
 */
export function roundingStep(code: CurrencyCode): number {
  const rate = rateFor(code);
  return rate < 10 ? 1 : 10 ** Math.floor(Math.log10(rate));
}

const NBSP = ' ';

function withSymbol(currency: Currency, digits: string): string {
  // Letter symbols need a gap ("CHF 120"); sign symbols sit tight ("€120").
  return /^[A-Z]{3}$/.test(currency.symbol)
    ? `${currency.symbol}${NBSP}${digits}`
    : `${currency.symbol}${digits}`;
}

/** A USD amount shown in `code`, rounded to an honest step: "€1,240". */
export function formatMoney(usd: number, code: CurrencyCode = DEFAULT_CURRENCY): string {
  const step = roundingStep(code);
  const value = Math.round(fromUsd(usd, code) / step) * step;
  return withSymbol(getCurrency(code), value.toLocaleString('en-US'));
}

/** Short money for tight spots (chart caps): $840, €1.2k, ¥180k, ₩1.6M. */
export function formatMoneyCompact(usd: number, code: CurrencyCode = DEFAULT_CURRENCY): string {
  const v = Math.round(fromUsd(usd, code));
  const currency = getCurrency(code);
  const short = (n: number, unit: string) =>
    `${n < 10 ? n.toFixed(1).replace(/\.0$/, '') : Math.round(n)}${unit}`;
  if (v < 1000) return withSymbol(currency, String(v));
  if (v < 1_000_000) return withSymbol(currency, short(v / 1000, 'k'));
  if (v < 1_000_000_000) return withSymbol(currency, short(v / 1_000_000, 'M'));
  return withSymbol(currency, short(v / 1_000_000_000, 'B'));
}

/**
 * Euro-area members (as of 2026, Bulgaria included) and other regions whose
 * currency we carry, keyed by ISO 3166-1 alpha-2 region code.
 */
const EURO_REGIONS = [
  'AT', 'BE', 'BG', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK',
];
const REGION_CURRENCY: Record<string, CurrencyCode> = {
  ...Object.fromEntries(EURO_REGIONS.map((r) => [r, 'EUR'])),
  US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD', JP: 'JPY', KR: 'KRW', CN: 'CNY', HK: 'HKD',
  SG: 'SGD', IN: 'INR', ID: 'IDR', TH: 'THB', AE: 'AED', QA: 'QAR', TR: 'TRY', CH: 'CHF', LI: 'CHF',
  SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK', PL: 'PLN', CZ: 'CZK', HU: 'HUF', MX: 'MXN', BR: 'BRL',
  ZA: 'ZAR',
};

/** "en-GB" → GBP, "de-AT" → EUR, "es-419" or unknown → undefined. */
export function currencyForLocale(locale: string): CurrencyCode | undefined {
  const region = locale
    .split(/[-_]/)
    .slice(1)
    .find((part) => /^[A-Za-z]{2}$/.test(part))
    ?.toUpperCase();
  const code = region ? REGION_CURRENCY[region] : undefined;
  return code && isCurrencyCode(code) ? code : undefined;
}

let detected: CurrencyCode | undefined;

/** Best guess at the viewer's currency from the device's language settings. */
export function deviceCurrency(): CurrencyCode {
  return (detected ??= detectCurrency());
}

function detectCurrency(): CurrencyCode {
  const locales: string[] = [];
  try {
    if (typeof navigator !== 'undefined' && Array.isArray(navigator.languages)) locales.push(...navigator.languages);
  } catch {}
  try {
    locales.push(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {}
  for (const locale of locales) {
    const code = locale && currencyForLocale(locale);
    if (code) return code;
  }
  return DEFAULT_CURRENCY;
}

/** "1 December 2026", for the rate footnote. */
export function fxDateLabel(): string {
  const [y, m, d] = FX.asOf.split('-').map(Number);
  return `${d} ${monthName(m)} ${y}`;
}
