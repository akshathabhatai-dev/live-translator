// Accessibility (axe, WCAG 2.2 A and AA) and performance (Lighthouse mobile).
// Usage: check.mjs [--only=axe|lighthouse] /path [/path ...]
// Env: BASE_URL (required), MIN_PERFORMANCE (default 90),
//      CHECK_COOKIE (test login only, e.g. "session=...").
// Exits 1 if any page fails and 2 if the checks could not run.
import { AxeBuilder } from '@axe-core/playwright';
import lighthouse from 'lighthouse';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--only='))?.slice(7);
const paths = args.filter((a) => !a.startsWith('--'));
const { BASE_URL, CHECK_COOKIE } = process.env;
const minimum = Number(process.env.MIN_PERFORMANCE ?? 90);
if (!BASE_URL || !paths.length || (only && !['axe', 'lighthouse'].includes(only))
    || !(minimum >= 0 && minimum <= 100)) {
  console.error('Usage: BASE_URL=http://site.test:3000 check.mjs [--only=axe|lighthouse] /path ...');
  process.exit(2);
}

const PORT = 9222;
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const headers = CHECK_COOKIE ? { Cookie: CHECK_COOKIE } : {};
const VIEWPORTS = { mobile: { width: 375, height: 812 }, desktop: { width: 1280, height: 800 } };
let failed = false;

const browser = await chromium.launch({
  args: [`--remote-debugging-port=${PORT}`, '--no-sandbox', '--disable-dev-shm-usage'],
});

// An error or login page could pass the checks and hide the real result.
async function open(page, path) {
  const url = new URL(path, BASE_URL);
  const response = await page.goto(url.href, { waitUntil: 'load', timeout: 20000 });
  if (!response?.ok()) throw new Error(`${path} returned ${response?.status()}`);
  if (new URL(page.url()).pathname !== url.pathname) throw new Error(`${path} redirected to ${page.url()}`);
}

async function axe(path, name) {
  const context = await browser.newContext({
    viewport: VIEWPORTS[name], extraHTTPHeaders: headers, reducedMotion: 'reduce',
  });
  try {
    const page = await context.newPage();
    await open(page, path);
    const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
    const problems = violations.map((v) =>
      `    ${v.id} (${v.impact}, ${v.nodes.length}x): ${v.help}\n`
      + v.nodes.slice(0, 3).map((n) => `      ${n.target.join(' ')}`).join('\n'));
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    if (sideways) problems.push('    page scrolls sideways at this width');
    return problems;
  } finally {
    await context.close();
  }
}

async function preflight(path) {
  const context = await browser.newContext({ extraHTTPHeaders: headers });
  try { await open(await context.newPage(), path); } finally { await context.close(); }
}

async function measure(path) {
  const { lhr } = await lighthouse(new URL(path, BASE_URL).href, {
    port: PORT, onlyCategories: ['performance'], extraHeaders: headers, logLevel: 'silent',
  });
  if (lhr.runtimeError) throw new Error(lhr.runtimeError.message);
  if (lhr.categories.performance.score === null) throw new Error('no score');
  return lhr;
}

const score = (lhr) => Math.round(lhr.categories.performance.score * 100);

try {
  if (only !== 'lighthouse') {
    // Scans don't affect each other, so run them together.
    const jobs = paths.flatMap((path) => Object.keys(VIEWPORTS).map((view) => ({ path, view })));
    const results = await Promise.all(jobs.map(({ path, view }) => axe(path, view)));
    jobs.forEach(({ path, view }, i) => {
      console.log(`${results[i].length ? 'FAIL' : 'PASS'} accessibility ${path} (${view})`);
      if (results[i].length) { failed = true; console.log(results[i].join('\n')); }
    });
  }
  if (only !== 'axe') {
    if (only) await Promise.all(paths.map(preflight)); // The axe scan already did this.
    for (const path of paths) { // One at a time: parallel runs would distort the scores.
      const runs = [await measure(path)];
      // A result near or below the limit is noisy, so take the median of three.
      if (score(runs[0]) < minimum + 5) runs.push(await measure(path), await measure(path));
      const lhr = [...runs].sort((a, b) => score(a) - score(b))[Math.floor(runs.length / 2)];
      const ok = score(lhr) >= minimum;
      if (!ok) failed = true;
      const show = (id) => lhr.audits[id]?.displayValue ?? 'n/a';
      console.log(`${ok ? 'PASS' : 'FAIL'} performance ${path}: ${score(lhr)} (runs ${runs.map(score).join(', ')}; minimum ${minimum})`
        + ` LCP ${show('largest-contentful-paint')}, CLS ${show('cumulative-layout-shift')}, TBT ${show('total-blocking-time')}`);
      if (!ok) {
        Object.values(lhr.audits)
          .filter((a) => a.score !== null && a.score < 0.9 && a.details && a.scoreDisplayMode !== 'informative')
          .slice(0, 8)
          .forEach((a) => console.log(`    ${a.title}${a.displayValue ? `: ${a.displayValue}` : ''}`));
      }
    }
  }
} catch (error) {
  console.error(`Checks could not finish: ${error.message.split('\n')[0]}`);
  await browser.close();
  process.exit(2);
}
await browser.close();
process.exit(failed ? 1 : 0);
