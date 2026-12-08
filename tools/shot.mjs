// usage: node tools/shot.mjs <url|file> <out.jpg> [w] [h] [waitMs] [evalJs]
import { chromium } from 'playwright';
import path from 'node:path';
const [, , target, out, w = '1280', h = '720', wait = '1500', evalJs = ''] = process.argv;
const url = /^https?:/.test(target) ? target : 'file://' + path.resolve(target);
const browser = await chromium.launch({ args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: +(process.env.DPR || 1) });
page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[' + m.type() + ']', m.text()); });
page.on('pageerror', e => console.log('[pageerror]', e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(+wait);
if (evalJs) { const r = await page.evaluate(evalJs); if (r !== undefined) console.log('eval:', JSON.stringify(r)); await page.waitForTimeout(400); }
await page.screenshot({ path: out, type: out.endsWith('.png') ? 'png' : 'jpeg', ...(out.endsWith('.png') ? {} : { quality: 70 }) });
await browser.close();
