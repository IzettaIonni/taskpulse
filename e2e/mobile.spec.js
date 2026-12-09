/** Phone layout (390×844): board fits ~one screen, columns swipe sideways, filters fold, cards have Move to…, toasts on top. */
const { chromium } = require('playwright');
const h = require('./harness');
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);

(async () => {
  h.reset();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await h.routeAssets(ctx);
  const p = await ctx.newPage();
  await p.goto(h.URL); await p.waitForSelector('#auth-form');
  await h.demoLogin(p, 'Aruzhan Bekova'); await p.waitForSelector('.task-card');
  await p.waitForFunction(() => !store.loadingWs && ui.pending === 0);

  const height = await p.evaluate(() => document.documentElement.scrollHeight);
  // Was 2626px before the swipe strip. 1.5 screens leaves room for font metrics: tests stub Inter, and the
  // fallback fonts differ by OS (1180px here, 1214px on the Ubuntu CI runner).
  ok('board page fits about one screen', height <= 844 * 1.5, `${height}px`);
  ok('no horizontal page scroll', !(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));

  ok('filters are folded behind a Filters button', !(await p.isVisible('#filter-search')) && await p.isVisible('button:has-text("Filters")'));
  await p.click('button:has-text("Filters")');
  ok('Filters button reveals the search box', await p.isVisible('#filter-search'));

  ok('column chips show counts', /To Do\s*2/.test(await p.textContent('#column-chips')));
  await p.click('#column-chips button:has-text("Done")'); await p.waitForTimeout(700);
  const box = await p.locator('section[aria-label="Done"]').boundingBox();
  ok('tapping a chip brings that column into view', box && box.x >= -2 && box.x < 120, box && `x=${Math.round(box.x)}`);

  const card = p.locator('.task-card', { hasText: 'Prepare final demo script' });
  await card.locator('select[aria-label="Move task to column"]').selectOption('review');
  await p.waitForFunction(() => ui.pending === 0); await p.waitForTimeout(300);
  ok('Move to… moves the card', await p.locator('section[aria-label="Review"] .task-card', { hasText: 'Prepare final demo script' }).count() === 1);

  const toast = await p.locator('#toast-container > div').first().boundingBox();
  ok('toasts appear at the top on phones', toast && toast.y < 120, toast && `y=${Math.round(toast.y)}`);
  const before = await p.locator('#toast-container > div').count();
  await p.locator('#toast-container > div').first().tap(); await p.waitForTimeout(350);
  ok('tapping a toast dismisses it at once', (await p.locator('#toast-container > div').count()) === before - 1);

  await b.close();
  console.log(results.join('\n'));
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
