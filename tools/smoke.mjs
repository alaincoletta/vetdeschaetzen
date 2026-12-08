// Smoke test for the hero interaction, run against a live server:
//   npm run dev -- --port 5199   then   npm run check:hero
// Exits non-zero if the plate does not dock, follow the pointer, hold an exposure and return.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';

const url = process.env.URL || 'http://localhost:5199/';
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
const problems = [];
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
page.on('pageerror', e => problems.push(e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForSelector('.hero--ready', { timeout: 15000 });
await page.waitForTimeout(1200);

const read = () => page.evaluate(() => {
  const plate = document.querySelector('.plate'), r = plate.getBoundingClientRect(), hero = document.querySelector('.hero');
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, plate: plate.className, hero: hero.className, label: plate.querySelector('strong').textContent, cursor: getComputedStyle(hero).cursor };
});
const near = (a, b, tolerance = 6) => Math.abs(a - b) <= tolerance;

const docked = await read();
assert.ok(!docked.hero.includes('is-carrying'), 'plate starts in its dock');
assert.notEqual(docked.label, 'No anatomy in field', 'the docked plate rests over the horse');

await page.mouse.move(600, 300);
await page.mouse.move(1000, 420, { steps: 12 });
await page.waitForTimeout(700);
const carried = await read();
assert.ok(near(carried.x, 1000) && near(carried.y, 420), `plate follows the pointer (at ${carried.x.toFixed(0)}, ${carried.y.toFixed(0)})`);
assert.equal(carried.cursor, 'none', 'the plate replaces the cursor');
assert.ok(carried.plate.includes('is-carried'));

await page.mouse.click(1000, 420);
await page.waitForTimeout(500);
assert.ok((await read()).plate.includes('is-held'), 'a click holds the exposure');
await page.waitForTimeout(2600);
assert.ok(!(await read()).plate.includes('is-held'), 'the hold releases by itself');

await page.mouse.move(300, 600, { steps: 8 });
await page.waitForTimeout(1600);
const released = await read();
assert.ok(near(released.x, docked.x, 12) && near(released.y, docked.y, 12), 'over the copy, the plate goes back to its dock');
assert.equal(released.cursor, 'auto', 'and the normal cursor returns');

const fps = await page.evaluate(() => new Promise(res => { let n = 0; const t0 = performance.now(); const f = () => { n++; if (performance.now() - t0 < 1500) requestAnimationFrame(f); else res(Math.round(n / 1.5)); }; requestAnimationFrame(f); }));
assert.deepEqual(problems, [], 'no console warnings or errors');
console.log(`hero ok · ${fps} fps`);
await browser.close();
