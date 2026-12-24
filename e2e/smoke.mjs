/**
 * End-to-end smoke test against the static web export.
 *
 * Usage:
 *   npm run build:web
 *   npm run e2e
 *
 * Drives the full happy path: create a trip with three friends (London,
 * New York, Tokyo), check rankings render, open the top destination, verify
 * the per-person breakdown, confirm the trip survives a reload, follow a
 * share link into the join flow, and capture the same screens in dark mode.
 * Screenshots for every step land in e2e/.artifacts/.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';

const PORT = 8899;
const ARTIFACTS = new URL('./.artifacts/', import.meta.url).pathname;
mkdirSync(ARTIFACTS, { recursive: true });
const shot = (name) => `${ARTIFACTS}${name}.png`;
// Entrance animations run ~0.5–0.9s; screenshots wait for them to settle.
const settle = (page) => page.waitForTimeout(1200);

// Static server with clean-URL rewrites (/join → join.html), matching how a
// real static host serves the expo export.
const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};
const server = createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const candidates = [
    join('dist', pathname === '/' ? 'index.html' : pathname),
    join('dist', `${pathname}.html`),
    'dist/index.html',
  ];
  const file = candidates.find((f) => existsSync(f) && !f.endsWith('/'));
  res.setHeader('Content-Type', MIME[extname(file)] ?? 'application/octet-stream');
  res.end(readFileSync(file));
}).listen(PORT);
await new Promise((r) => setTimeout(r, 300));

// Prefer an explicit CHROMIUM_PATH, then the sandbox's pre-installed browser,
// otherwise let Playwright resolve its own managed install (CI).
const chromiumPath =
  process.env.CHROMIUM_PATH ??
  (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);

let browser;
try {
  browser = await chromium.launch(chromiumPath ? { executablePath: chromiumPath } : {});
  const page = await browser.newPage({ viewport: { width: 420, height: 860 } });
  page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));

  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Find the fairest', { timeout: 15000 });
  console.log('home OK');

  await page.click('text=Plan a trip');
  await page.waitForSelector('text=Trip name', { timeout: 15000 });
  // Until the form is valid, the button is off, looks off, and says why.
  const submit = page.getByRole('button', { name: 'Find our city' });
  const submitColor = () => submit.evaluate((el) => getComputedStyle(el).backgroundColor);
  if (!(await submit.isDisabled())) throw new Error('empty form can be submitted');
  const disabledColor = await submitColor();
  await page.getByText('Name the trip and give at least two friends').waitFor();
  await page.fill('input[placeholder*="reunion"]', 'Summer reunion');
  console.log('form OK');

  const searchField = page.locator('input[placeholder*="Search cities"]');
  const addFriend = async (query, code) => {
    await page.click('text=Choose a city');
    await searchField.fill(query);
    await page.click(`[data-testid="city-option-${code}"]`);
    // The picker must close once a city is chosen.
    await searchField.waitFor({ state: 'hidden' });
  };
  await addFriend('london', 'LON');
  await addFriend('new york', 'NYC');
  await page.click('text=Add another friend');
  await addFriend('tokyo', 'TYO');
  console.log('travelers OK');

  await page.getByText('Add another friend').waitFor();
  await page.locator('input[placeholder*="reunion"]').scrollIntoViewIfNeeded();
  await settle(page);
  await page.screenshot({ path: shot('02-form') });
  if ((await submitColor()) === disabledColor) throw new Error('disabled button looks enabled');
  await page.click('text=Find our city');
  await page.waitForSelector('text=Best match', { timeout: 20000 });
  const first = await page.getByRole('button', { name: /^1 / }).innerText();
  console.log('results OK, top pick:', first.replace(/\n/g, ' | '));
  await settle(page);
  await page.screenshot({ path: shot('03-results') });
  // Two-digit ranks stay on one line.
  const rankHeight = async (n) =>
    (await page.getByRole('button', { name: new RegExp(`^${n} `) }).getByText(String(n), { exact: true }).boundingBox()).height;
  if ((await rankHeight(10)) > (await rankHeight(9))) throw new Error('rank 10 wraps');

  await page.getByRole('button', { name: /^1 / }).click();
  await page.waitForSelector('text=Who pays what', { timeout: 15000 });
  console.log('detail OK');
  await settle(page);
  await page.screenshot({ path: shot('04-detail'), fullPage: true });

  // Live-price hand-off: links must carry the route and suggested dates.
  // Stub the destination so the test never depends on a third-party site.
  await page.context().route('https://www.kayak.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<p>stub</p>' }),
  );
  await page.getByText('Check live prices').scrollIntoViewIfNeeded();
  await settle(page);
  await page.screenshot({ path: shot('12-live-prices') });
  const [popup] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('button', { name: 'Kayak flights for Friend 1' }).click(),
  ]);
  await popup.waitForLoadState();
  const kayakUrl = popup.url();
  await popup.close();
  if (!/^https:\/\/www\.kayak\.com\/flights\/LON-[A-Z]{3}\/\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}\/$/.test(kayakUrl)) {
    throw new Error(`unexpected Kayak link: ${kayakUrl}`);
  }
  console.log(`live prices OK: ${kayakUrl}`);

  // Veto: Friend 1 rules the top pick out; the ranking moves on without it.
  const vetoedCity = first.split('\n')[2];
  await page.getByRole('button', { name: `Friend 1 is in on ${vetoedCity}` }).click();
  await page.getByRole('button', { name: `Friend 1 is out on ${vetoedCity}` }).waitFor();
  await settle(page);
  await page.screenshot({ path: shot('11-veto') });
  await page.getByRole('button', { name: 'Back' }).filter({ visible: true }).first().click();
  await page.getByText('1 ruled out').waitFor({ timeout: 20000 });
  const afterVeto = (await page.getByRole('button', { name: /^1 / }).innerText()).split('\n')[2];
  if (afterVeto === vetoedCity) throw new Error(`veto ignored: ${vetoedCity} still ranked first`);
  console.log(`veto OK: ${vetoedCity} out, new top pick ${afterVeto}`);

  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.waitForSelector('text=Summer reunion', { timeout: 15000 });
  console.log('persistence OK');
  await settle(page);
  await page.screenshot({ path: shot('01-home') });

  // Share → join flow: copy the invite link, open it in a fresh profile.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('text=Summer reunion');
  await page.waitForSelector('text=Best match', { timeout: 20000 });
  const shareButton = page.getByRole('button', { name: 'Share' }).filter({ visible: true }).first();
  await shareButton.click();
  await page.getByText('Copied').first().waitFor({ timeout: 5000 });
  const link = await page.evaluate(() => navigator.clipboard.readText());
  if (!link.includes('/join?d=')) throw new Error(`unexpected share link: ${link}`);

  const guest = await browser.newPage({ viewport: { width: 420, height: 860 } });
  const joinUrl = new URL(link);
  await guest.goto(`http://localhost:${PORT}${joinUrl.pathname}${joinUrl.search}`, {
    waitUntil: 'networkidle',
  });
  await guest.waitForSelector("text=invited", { timeout: 15000 });
  await settle(guest);
  await guest.screenshot({ path: shot('05-join') });
  await guest.click('text=Add to my trips');
  await guest.waitForSelector('text=Best match', { timeout: 20000 });
  console.log('share/join OK');

  // Refine: a beach-only filter must put a beach city first, live.
  const BEACH_CITIES = ['Barcelona', 'Lisbon', 'Athens', 'Palma de Mallorca', 'Miami', 'Los Angeles', 'Cancún', 'Rio de Janeiro', 'Dubai', 'Cape Town', 'Bali (Denpasar)', 'Sydney'];
  await page.getByRole('button', { name: 'Refine' }).first().click();
  await page.getByText(/of \d+ cities match/).waitFor({ timeout: 5000 });
  // Restore the city vetoed earlier.
  await page.getByRole('button', { name: `Restore ${vetoedCity}` }).click();
  await page.getByText('1 ruled out').waitFor({ state: 'hidden' });
  await page.getByRole('button', { name: 'Beach', exact: true }).click();
  await settle(page);
  await page.screenshot({ path: shot('09-refine-sheet') });
  await page.getByRole('button', { name: /^Show \d+ cities$/ }).click();
  await page.getByText(/of \d+ cities match/).waitFor({ state: 'hidden' });
  await page.waitForTimeout(600);
  const topPick = (await page.getByRole('button', { name: /^1 / }).innerText()).split('\n')[2];
  if (!BEACH_CITIES.includes(topPick)) throw new Error(`beach filter: top pick ${topPick} is not a beach city`);
  await settle(page);
  await page.screenshot({ path: shot('08-refined') });
  console.log(`refine OK, beach top pick: ${topPick}`);

  // When's cheapest: preview the cheapest month, then re-plan the trip for it.
  await page.getByText("When's cheapest?").waitFor({ timeout: 20000 });
  const cheapestColumn = page.getByRole('button', { name: /, cheapest$/ });
  const cheapestLabel = await cheapestColumn.getAttribute('aria-label');
  const cheapestMonthName = cheapestLabel.split(':')[0];
  await cheapestColumn.scrollIntoViewIfNeeded();
  await cheapestColumn.click();
  const meta = await page.getByText(/^\w+ · \d+ nights · \d+ flying in$/).first().innerText();
  const currentMonthName = meta.split(' · ')[0];
  if (cheapestMonthName !== currentMonthName) {
    const plan = page.getByRole('button', { name: `Plan for ${cheapestMonthName}` });
    await plan.waitFor({ timeout: 5000 });
    await settle(page);
    await page.screenshot({ path: shot('10-months') });
    await plan.click();
    await page
      .getByText(new RegExp(`^${cheapestMonthName} · \\d+ nights · \\d+ flying in$`))
      .waitFor({ timeout: 20000 });
  }
  console.log(`months OK, cheapest: ${cheapestLabel}`);

  // Dark mode: reuse the invite link so the same trip renders on dark stock.
  const darkContext = await browser.newContext({
    viewport: { width: 420, height: 900 },
    colorScheme: 'dark',
  });
  const darkPage = await darkContext.newPage();
  await darkPage.goto(`http://localhost:${PORT}${joinUrl.pathname}${joinUrl.search}`, {
    waitUntil: 'networkidle',
  });
  await darkPage.waitForSelector('text=invited', { timeout: 15000 });
  await darkPage.click('text=Add to my trips');
  await darkPage.waitForSelector('text=Best match', { timeout: 20000 });
  await settle(darkPage);
  await darkPage.screenshot({ path: shot('06-dark-results') });
  await darkPage.getByRole('button', { name: /^1 / }).click();
  await darkPage.waitForSelector('text=Who pays what', { timeout: 15000 });
  await settle(darkPage);
  await darkPage.screenshot({ path: shot('07-dark-detail') });
  await darkContext.close();
  console.log('dark mode OK');

  // First run: a fresh visitor can try a ready-made trip in one tap.
  const fresh = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const newcomer = await fresh.newPage();
  await newcomer.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await newcomer.getByRole('button', { name: 'Try an example' }).click();
  await newcomer.waitForSelector('text=Best match', { timeout: 20000 });
  console.log('example trip OK');

  // Deleting asks first; keeping the trip changes nothing, confirming goes home.
  const tripUrl = newcomer.url();
  // Saving is debounced, so wait for the trip to reach storage before reloading.
  await newcomer.waitForFunction(
    (id) => (localStorage.getItem('gotogether/trips/v1') ?? '').includes(id),
    tripUrl.split('/').pop(),
  );
  await newcomer.goto(tripUrl.replace(/\/trip\/(.+)$/, '/new-trip?id=$1'), { waitUntil: 'networkidle' });
  await newcomer.getByRole('button', { name: 'Delete this trip' }).click();
  await newcomer.getByRole('button', { name: 'Delete trip', exact: true }).waitFor();
  await settle(newcomer);
  await newcomer.screenshot({ path: shot('16-delete-confirm') });
  await newcomer.getByRole('button', { name: 'Keep trip' }).click();
  await newcomer.getByRole('button', { name: 'Keep trip' }).waitFor({ state: 'hidden' });
  await newcomer.getByRole('button', { name: 'Delete this trip' }).click();
  await newcomer.getByRole('button', { name: 'Delete trip', exact: true }).click();
  await newcomer.getByText('Find the fairest').filter({ visible: true }).first().waitFor();
  await settle(newcomer);
  // A link to the deleted trip explains itself and leads home.
  await newcomer.goto(tripUrl, { waitUntil: 'networkidle' });
  await newcomer.getByText("This trip isn't on this device.").waitFor();
  await settle(newcomer);
  await newcomer.screenshot({ path: shot('17-missing-trip') });
  await newcomer.getByRole('button', { name: 'Go to my trips' }).click();
  await newcomer.getByRole('button', { name: 'Try an example' }).filter({ visible: true }).first().waitFor();
  console.log('delete + missing trip OK');

  // A mangled invite (unknown city) must show the friendly error, not crash.
  const badLink = Buffer.from(
    JSON.stringify({ v: 1, trip: { name: 'x', month: 5, nights: 3, travelers: [{ originCode: 'ZZZ' }] } }),
  ).toString('base64url');
  await newcomer.goto(`http://localhost:${PORT}/join?d=${badLink}`, { waitUntil: 'networkidle' });
  await newcomer.getByText("This invitation didn't survive the trip.").waitFor({ timeout: 15000 });
  await fresh.close();
  console.log('bad invite OK');

  // Currencies: a UK phone shows pounds by default; picking yen sticks, and
  // each pass also prints its total in the traveler's own money.
  const uk = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB' });
  const ukPage = await uk.newPage();
  await ukPage.goto(`http://localhost:${PORT}${joinUrl.pathname}${joinUrl.search}`, { waitUntil: 'networkidle' });
  await ukPage.waitForSelector('text=invited', { timeout: 15000 });
  await ukPage.click('text=Add to my trips');
  await ukPage.waitForSelector('text=Best match', { timeout: 20000 });
  const ukTop = await ukPage.getByRole('button', { name: /^1 / }).innerText();
  if (!/£\d/.test(ukTop)) throw new Error(`expected pounds on an en-GB device: ${ukTop}`);
  await ukPage.getByTestId('currency-button').first().click();
  await ukPage.getByText('Show prices in').waitFor({ timeout: 5000 });
  await settle(ukPage);
  await ukPage.screenshot({ path: shot('13-currency-sheet') });
  await ukPage.getByTestId('currency-option-JPY').click();
  await ukPage.getByText('Show prices in').waitFor({ state: 'hidden' });
  const yenTop = await ukPage.getByRole('button', { name: /^1 / }).innerText();
  if (!/¥[\d,]+00\n/.test(yenTop)) throw new Error(`expected yen rounded to ¥100: ${yenTop}`);
  await settle(ukPage);
  await ukPage.screenshot({ path: shot('14-results-yen') });
  await ukPage.getByRole('button', { name: /^1 / }).click();
  await ukPage.waitForSelector('text=Who pays what', { timeout: 15000 });
  await ukPage.getByText(/^≈ £[\d,]+ in pounds$/).first().waitFor({ timeout: 5000 });
  await ukPage.getByText(/^≈ \$[\d,]+ in US dollars$/).first().waitFor({ timeout: 5000 });
  await settle(ukPage);
  await ukPage.screenshot({ path: shot('15-passes-yen'), fullPage: true });
  await ukPage.reload({ waitUntil: 'networkidle' });
  await ukPage.waitForSelector('text=Who pays what', { timeout: 15000 });
  await ukPage.getByText(/^≈ £[\d,]+ in pounds$/).first().waitFor({ timeout: 5000 });
  await uk.close();
  console.log(`currency OK: ${yenTop.split('\n')[4]} each`);

  // Live fares: with a published table, flights use it and say when it was
  // updated; a route the table lacks stays an estimate, scaled to match.
  const today = new Date();
  const months = Array.from({ length: 13 }, (_, i) =>
    new Date(Date.UTC(today.getFullYear(), today.getMonth() + i, 1)).toISOString().slice(0, 7),
  );
  const cityCodes = [...readFileSync('src/lib/data/cities.ts', 'utf8').matchAll(/code: '([A-Z]{3})'/g)].map((m) => m[1]);
  const fares = {};
  for (const origin of ['LON', 'NYC']) {
    for (const code of cityCodes) if (code !== origin) fares[`${origin}-${code}`] = months.map(() => 321);
  }
  const openWithFares = async (fetchedAt) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-US' });
    await context.route('**/live-fares.json', (route) =>
      route.fulfill({ json: { fetchedAt, estimateScale: 0.8, months, fares } }),
    );
    const p = await context.newPage();
    await p.goto(`http://localhost:${PORT}${joinUrl.pathname}${joinUrl.search}`, { waitUntil: 'networkidle' });
    await p.click('text=Add to my trips');
    await p.waitForSelector('text=Best match', { timeout: 20000 });
    return { context, p };
  };
  const live = await openWithFares(today.toISOString());
  await live.p.getByText(/Flights use recent real fares where we have them, updated \d+ \w+\./).waitFor();
  await settle(live.p);
  await live.p.screenshot({ path: shot('18-live-results') });
  await live.p.getByRole('button', { name: /^1 / }).click();
  await live.p.waitForSelector('text=Who pays what', { timeout: 15000 });
  await live.p.getByRole('button', { name: /^Friend 1: from London/ }).click();
  await live.p.getByText('Return flight, recent fare').waitFor({ timeout: 5000 });
  await live.p.getByText('$321').first().waitFor();
  await live.p.getByText(/^Flights for 2 of 3 friends are the lowest return fares found recently for \w+, updated \d+ \w+; the rest are estimates\./).waitFor();
  await settle(live.p);
  await live.p.screenshot({ path: shot('19-live-detail'), fullPage: true });
  await live.context.close();
  // An out-of-date table must not pass as live.
  const stale = await openWithFares(new Date(today.getTime() - 5 * 86_400_000).toISOString());
  if (await stale.p.getByText(/recent real fares/).count()) throw new Error('stale fares shown as live');
  await stale.context.close();
  console.log('live fares OK');

  console.log('SMOKE PASS');
} finally {
  await browser?.close();
  server.close();
}
