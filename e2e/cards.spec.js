/** Cards: R/A avatars with full names for assistive tech; sorting inside columns, remembered. */
const { chromium } = require('playwright');
const h = require('./harness');
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);
const settled = (p) => p.waitForFunction(() => !store.loadingWs && ui.pending === 0);
const todo = (p) => p.$$eval('section[aria-label="To Do"] .task-card h4', hs => hs.map(x => x.textContent.trim().slice(0, 12)));

(async () => {
  h.reset();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 820 } });
  await h.routeAssets(ctx);
  const p = await ctx.newPage();
  await p.goto(h.URL); await p.waitForSelector('#auth-form');
  await h.demoLogin(p, 'Aruzhan Bekova'); await p.waitForSelector('.task-card'); await settled(p);

  const card = p.locator('.task-card', { hasText: 'Usability test' });
  const r = card.locator('[aria-label="Responsible: Timur Zhakupov"]');
  const a = card.locator('[aria-label="Accountable: Aruzhan Bekova"]');
  ok('card shows R as an avatar named for assistive tech', await r.count() === 1 && /^[A-Z]{2}$/.test((await r.locator('[data-initials]').textContent()).trim()));
  ok('card shows A as an avatar named for assistive tech', await a.count() === 1);
  ok('full names are in the tooltip', (await r.getAttribute('title')) === 'Responsible: Timur Zhakupov');

  await p.evaluate(async () => {
    const d = new Date(); d.setDate(d.getDate() + 1);
    const due = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    await api.createTask('ws_demo', { title: 'Zz low prio', status: 'todo', priority: 'low', dueDate: due,
      raci: { responsibleId: 'u_demo_pm', accountableId: 'u_demo_pm', consultedIds: [], informedIds: [] } });
    await loadWorkspace('ws_demo');
  });
  await settled(p);
  ok('default order is creation order', JSON.stringify(await todo(p)) === JSON.stringify(['Usability te', 'Prepare fina', 'Zz low prio']), (await todo(p)).join(' | '));
  await p.selectOption('#sort-tasks', 'due');
  ok('sort by due date', JSON.stringify(await todo(p)) === JSON.stringify(['Zz low prio', 'Usability te', 'Prepare fina']), (await todo(p)).join(' | '));
  await p.selectOption('#sort-tasks', 'priority');
  ok('sort by priority', JSON.stringify(await todo(p)) === JSON.stringify(['Usability te', 'Prepare fina', 'Zz low prio']), (await todo(p)).join(' | '));
  await p.selectOption('#sort-tasks', 'due');
  await p.reload(); await p.waitForSelector('.task-card'); await settled(p);
  ok('the chosen sort is remembered', (await p.inputValue('#sort-tasks')) === 'due' && (await todo(p))[0] === 'Zz low prio');

  await b.close();
  console.log(results.join('\n'));
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
