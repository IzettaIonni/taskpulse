/** Region rendering: unrelated parts of the page are not rebuilt, so focus and scroll survive updates. */
const { chromium } = require('playwright');
const h = require('./harness');
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);

(async () => {
  h.reset();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 820 } });
  await h.routeAssets(ctx);
  const p = await ctx.newPage();
  await p.goto(h.URL); await p.waitForSelector('#auth-form');
  await h.demoLogin(p, 'Aruzhan Bekova'); await p.waitForSelector('.task-card');
  await p.waitForFunction(() => !store.loadingWs && ui.pending === 0);

  await p.evaluate(() => { window.__header = document.querySelector('header'); window.__footer = document.querySelector('footer'); });
  await p.locator('.task-card', { hasText: 'Prepare final demo script' }).locator('[aria-label="Move right"]').click();
  await p.waitForFunction(() => ui.pending === 0); await p.waitForTimeout(300);
  ok('header is not rebuilt when a card moves', await p.evaluate(() => document.querySelector('header') === window.__header));
  ok('footer is not rebuilt when a card moves', await p.evaluate(() => document.querySelector('footer') === window.__footer));
  ok('the card did move', await p.locator('section[aria-label="In Progress"] .task-card', { hasText: 'Prepare final demo script' }).count() === 1);

  // Scroll survives an update that does not change the page height (a short window makes the page scroll; moving a
  // card between two short columns keeps both at their min-height). Moves that shorten the page may clamp — fine.
  await p.setViewportSize({ width: 1366, height: 520 }); await p.waitForTimeout(200);
  const card = p.locator('.task-card', { hasText: 'Implement group workspace' });
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await p.waitForTimeout(100);
  const before = await p.evaluate(() => window.scrollY);
  // Click through the DOM: Playwright's own click would scroll the button into view first.
  await card.locator('[aria-label="Move left"]').evaluate(el => el.click());
  await p.waitForFunction(() => ui.pending === 0); await p.waitForTimeout(300);
  const after = await p.evaluate(() => window.scrollY);
  ok('scroll position kept after an update', before > 100 && Math.abs(after - before) < 5, `${before} -> ${after}`);

  // Busy indicator must not force a header rebuild.
  await p.evaluate(() => { window.__header = document.querySelector('header'); });
  await p.evaluate(() => track(new Promise(r => setTimeout(r, 200)))); await p.waitForTimeout(300);
  ok('busy indicator does not rebuild the header', await p.evaluate(() => document.querySelector('header') === window.__header));

  await b.close();
  console.log(results.join('\n'));
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
