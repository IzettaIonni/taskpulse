/** WIP limits per column (contract v1.2): settings, "n/limit" in the column header, refusing a card into a full column. */
const { chromium } = require('playwright');
const h = require('./harness');
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);
const settled = (p) => p.waitForFunction(() => !store.loadingWs && ui.pending === 0);
const inCol = (p, col, title) => p.locator(`section[aria-label="${col}"] .task-card`, { hasText: title }).count();

(async () => {
  h.reset();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 820 } });
  await h.routeAssets(ctx);
  const p = await ctx.newPage();
  await p.goto(h.URL); await p.waitForSelector('#auth-form');
  await h.demoLogin(p, 'Aruzhan Bekova'); await p.waitForSelector('.task-card'); await settled(p);
  ok('no limits by default: header shows a plain count', !(await p.$('section[aria-label="In Progress"] [data-wip]')));

  await p.evaluate(() => openRosterModal()); await p.waitForSelector('#ws-settings-form');
  await p.fill('#ws-wip-in_progress', '2');
  await p.click('#ws-settings-form button[type=submit]'); await settled(p); await p.waitForTimeout(300);
  ok('limit is saved from settings', await p.evaluate(() => store.workspace.wipLimits.in_progress) === 2);
  ok('header shows count/limit', (await p.textContent('section[aria-label="In Progress"] [data-wip]')).replace(/\s/g, '') === '1/2');

  await p.locator('.task-card', { hasText: 'Usability test' }).locator('[aria-label="Move right"]').click(); await settled(p); await p.waitForTimeout(300);
  ok('a card may enter while there is room', await inCol(p, 'In Progress', 'Usability test') === 1);
  ok('a full column is highlighted', (await p.getAttribute('section[aria-label="In Progress"]', 'data-full')) === 'true');

  await p.locator('.task-card', { hasText: 'Prepare final demo script' }).locator('[aria-label="Move right"]').click(); await settled(p); await p.waitForTimeout(300);
  ok('entering a full column is refused', await inCol(p, 'To Do', 'Prepare final demo script') === 1);
  ok('…with a message naming the limit', /WIP limit/i.test(await p.textContent('#toast-container')));

  await p.locator('.task-card', { hasText: 'Usability test' }).locator('[aria-label="Move right"]').click(); await settled(p); await p.waitForTimeout(300);
  ok('moving out of a full column is allowed', await inCol(p, 'Review', 'Usability test') === 1);

  // The API refuses too (mock and real backend behave the same), even if the UI check is bypassed.
  const code = await p.evaluate(async () => {
    await api.updateWorkspace('ws_demo', { wipLimits: { review: 1 } });
    return api.updateTask('ws_demo', 't_demo_7', { status: 'review' }).then(() => 'ok', e => e.code);
  });
  ok('API: entering a full column → WIP_LIMIT_REACHED', code === 'WIP_LIMIT_REACHED', code);
  const bad = await p.evaluate(() => api.updateWorkspace('ws_demo', { wipLimits: { done: 3 } }).then(() => 'ok', e => e.code));
  ok('API: done cannot be limited', bad === 'VALIDATION_ERROR', bad);

  await b.close();
  console.log(results.join('\n'));
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
