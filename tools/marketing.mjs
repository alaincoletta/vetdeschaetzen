// Renders the marketing visuals from the live hero, so they always match the site.
//   npm run dev -- --port 5199      then      npm run marketing
// Output: marketing/visuals/*.jpg, public/og-image.jpg, marketing/one-pager.pdf
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const url = process.env.URL || 'http://localhost:5199/';
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'marketing/visuals');
fs.mkdirSync(out, { recursive: true });

const CSS = `
  .hero { height: 100vh !important; min-height: 0 !important; max-height: none !important; }
  .hero__copy, .hero__nav, .plate { display: none !important; }
  main > :not(.hero) { display: none !important; }
  .card { position: absolute; inset: 0; z-index: 5; color: var(--ink); font-family: var(--sans); pointer-events: none; }
  .card.on-dark { color: #eef4f7; }
  .card .k { margin: 0; font-size: var(--k, 15px); font-weight: 600; letter-spacing: 0.16em; text-transform: uppercase; opacity: 0.82; }
  .card h1 { margin: 0; font-family: var(--serif); font-weight: 460; font-variation-settings: 'opsz' 144; line-height: 0.98; letter-spacing: -0.028em; font-size: var(--h, 72px); text-wrap: balance; }
  .card h1 em { font-style: italic; font-weight: 420; color: var(--xray-ink); }
  .card.on-dark h1 em { color: #bcd3de; }
  .card p { margin: 0; font-size: var(--p, 22px); line-height: 1.4; }
  .card .mono { font-family: var(--mono); letter-spacing: 0.1em; text-transform: uppercase; font-size: var(--m, 14px); }
  .card .box { position: absolute; display: grid; gap: var(--gap, 22px); }
  .card .haze::before { content: ''; position: absolute; inset: -18% -22%; z-index: -1; background: radial-gradient(closest-side, rgb(250 238 222 / 0.82), rgb(250 238 222 / 0.5) 60%, transparent); }
  .card dl { margin: 0; display: grid; gap: 0; }
  .card dl div { padding: var(--row, 20px) 0; border-top: 1px solid rgb(220 235 242 / 0.28); display: grid; gap: 6px; }
  .card dt { font-family: var(--mono); letter-spacing: 0.14em; text-transform: uppercase; font-size: var(--m, 14px); color: #9fc0cf; }
  .card dd { margin: 0; font-family: var(--serif); font-size: var(--d, 34px); letter-spacing: -0.012em; line-height: 1.15; }
  .card .mark { display: flex; align-items: center; gap: 0.5em; font-family: var(--serif); font-weight: 560; font-size: var(--mark, 22px); letter-spacing: -0.01em; }
  .card .mark svg { width: 1.5em; height: 1.5em; }
  .frame { position: absolute; z-index: 4; border-radius: 7px; box-shadow: inset 0 0 0 1px rgb(200 225 240 / 0.16), 0 0 0 1px #2c363e, 0 0 0 12px #1a2127, 0 0 0 13px #0d1215, 0 30px 44px -6px rgb(12 20 26 / 0.42); }
`;
const MARK = `<span class="mark"><svg viewBox="0 0 32 32"><rect x="3.5" y="5.5" width="25" height="21" rx="4" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M11 22c0-5 1.2-8.500 4.600-11.400M15.600 10.600c2.400.4 4.100 1.600 5.400 3.900M14.200 14.300l5.200 5.500" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>Vet De Schaetzen</span>`;

const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });

/**
 * @param plate 'none' | 'full' | 'rear' (radiograph from mid-trunk back) | 'front' | 'window' (a framed plate over the hindquarters)
 * @param html  overlay markup (optional)
 */
async function card({ file, width, height, scale = 2, time = 1.79, plate = 'none', html = '', css = '', distance = 1, dark = false, quality = 88 }) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector('.hero--ready', { timeout: 20000 });
  await page.addStyleTag({ content: CSS + css });
  await page.evaluate(({ html, dark }) => {
    if (html) { const el = document.createElement('div'); el.className = 'card' + (dark ? ' on-dark' : ''); el.innerHTML = html; document.querySelector('.hero').append(el); }
  }, { html, dark });
  await page.waitForTimeout(500); // let the engine pick up the new size
  await page.evaluate(({ time, plate, width, height, distance }) => {
    const hero = window.__hero;
    hero.debug.time = time; // seconds into the loop: 1.79 is the passage with the near foreleg raised
    if (distance !== 1) { hero.debug.distance = distance; hero.resize(); } // stand further back, for room above the horse
    const at = (x, y, z) => hero.toScreen(hero.dock.clone().set(x, y, z), hero.dock.clone());
    const mid = at(0, 90, -12).x;
    const pad = 60;
    if (plate === 'window') {
      // from the girth to behind the tail, from above the croup to below the hooves
      const a = at(0, 172, 20), b = at(0, -7, -185);
      const rect = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, width: b.x - a.x, height: b.y - a.y };
      hero.debug.plate = rect;
      const frame = document.createElement('div');
      frame.className = 'frame';
      Object.assign(frame.style, { left: rect.x - rect.width / 2 + 'px', top: rect.y - rect.height / 2 + 'px', width: rect.width + 'px', height: rect.height + 'px' });
      document.querySelector('.hero').append(frame);
      return;
    }
    hero.debug.plate = plate === 'none' ? { x: -4000, y: -4000, width: 10, height: 10 }
      : plate === 'full' ? { x: width / 2, y: height / 2, width: width + pad, height: height + pad }
      : plate === 'rear' ? { x: (mid + width + pad) / 2, y: height / 2, width: width + pad - mid, height: height + pad }
      : { x: (mid - pad) / 2, y: height / 2, width: mid + pad, height: height + pad };
  }, { time, plate, width, height, distance });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(900);
  const target = path.join(out, file);
  await page.locator('.hero').screenshot({ path: target, type: 'jpeg', quality });
  console.log(path.relative(root, target), `${width * scale}×${height * scale}`);
  await page.close();
  return target;
}

// ── stills, for whoever lays out the next flyer ──────────────────────────
await card({ file: 'still-horse.jpg', width: 1920, height: 1080, scale: 1, time: 1.79 });
await card({ file: 'still-radiograph.jpg', width: 1920, height: 1080, scale: 1, time: 1.79, plate: 'full' });
await card({ file: 'still-split.jpg', width: 1920, height: 1080, scale: 1, time: 1.79, plate: 'rear' });

// ── link preview (Open Graph), 1200 × 630 ────────────────────────────────
const og = await card({
  file: 'og-image.jpg', width: 1200, height: 630, plate: 'rear', time: 1.79,
  html: `<div class="box haze" style="left:64px; bottom:66px; width:500px; --h:66px; --k:13px; --p:20px; --gap:18px">
      <p class="k">Dr. Melanie de Schaetzen · DVM</p>
      <h1>See the horse <em>beneath</em> the horse.</h1>
      <p>Pre-purchase examinations and orthopaedics for sport horses, by the veterinarian of the Belgian dressage team.</p>
    </div>
    <div class="box" style="left:64px; top:48px">${MARK}</div>`,
});
fs.copyFileSync(og, path.join(root, 'public/og-image.jpg'));

// ── LinkedIn banner, 1584 × 396 (the profile photo covers the lower left) ─
await card({
  file: 'linkedin-banner.jpg', width: 1584, height: 396, plate: 'rear', time: 1.79,
  html: `<div class="box haze" style="left:430px; top:92px; width:520px; --h:50px; --k:12px; --p:17px; --gap:12px">
      <p class="k">Equine orthopaedics · Pre-purchase examinations</p>
      <h1>See the horse <em>beneath</em> the horse.</h1>
      <p>Team veterinarian, Belgian dressage team</p>
    </div>`,
});

// ── square posts, 1080 × 1080 ────────────────────────────────────────────
await card({
  file: 'post-brand.jpg', width: 1080, height: 1080, scale: 1, plate: 'window', time: 1.79, distance: 1.2,
  html: `<div class="box" style="left:72px; top:64px">${MARK}</div>
    <div class="box" style="left:72px; top:150px; width:900px; --h:104px; --k:17px; --gap:26px">
      <p class="k">Dr. Melanie de Schaetzen · DVM</p>
      <h1>See the horse <em>beneath</em> the horse.</h1>
    </div>
    <div class="box" style="left:72px; bottom:50px; width:940px; --p:28px">
      <p>Pre-purchase examinations and orthopaedics for sport horses.</p>
    </div>`,
});
await card({
  file: 'post-record.jpg', width: 1080, height: 1080, scale: 1, plate: 'full', time: 1.79, dark: true,
  // lift the horse clear of the list; the strip this uncovers is the same black as the film
  css: '.hero { background: #030406 !important } .hero__stage { transform: translateY(-64px) }',
  html: `<div class="box" style="left:72px; top:64px; --mark:24px">${MARK}</div>
    <div class="box" style="left:72px; right:72px; top:150px; --h:70px; --k:16px; --gap:20px">
      <p class="k">Dr. Melanie de Schaetzen · DVM</p>
      <h1>Team veterinarian, <em>Belgian dressage team.</em></h1>
    </div>
    <div class="box" style="left:72px; bottom:64px; width:936px; --d:36px; --m:14px; --row:16px">
      <dl>
        <div><dt>Olympic Games</dt><dd>Tokyo 2020 · Paris 2024</dd></div>
        <div><dt>World Championships</dt><dd>Tryon 2018 · Herning 2022 · Aachen 2026</dd></div>
      </dl>
    </div>`,
});
await card({
  file: 'post-teaching.jpg', width: 1080, height: 1080, scale: 1, plate: 'window', time: 1.79, distance: 1.2,
  html: `<div class="box" style="left:72px; top:64px">${MARK}</div>
    <div class="box" style="left:72px; top:150px; width:920px; --h:80px; --k:17px; --gap:24px">
      <p class="k">Teaching · VetPD · 1–2 October 2027 · Poznań</p>
      <h1>The pre-purchase examination, <em>an international perspective.</em></h1>
    </div>
    <div class="box" style="left:72px; bottom:44px; width:960px; --p:24px">
      <p>Two days of lectures and hands-on training on live horses for equine veterinarians,<br>with Melanie de Schaetzen, Mark Georgetti and Maciej Przewoźny.</p>
    </div>`,
});

// ── one-pager (A4 PDF) ───────────────────────────────────────────────────
await card({ file: 'one-pager-header.jpg', width: 794, height: 302, plate: 'rear', time: 1.79 });
{
  const page = await browser.newPage();
  await page.goto('file://' + path.join(root, 'marketing/one-pager.html'));
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.pdf({ path: path.join(root, 'marketing/one-pager.pdf'), format: 'A4', printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  await page.setViewportSize({ width: 794, height: 1123 });
  await page.screenshot({ path: path.join(out, 'one-pager-preview.jpg'), type: 'jpeg', quality: 80, fullPage: true });
  console.log('marketing/one-pager.pdf');
  await page.close();
}
await browser.close();
