/** Live board updates: teammates' changes appear without reload; polling never disturbs what the user is doing. */
const { chromium } = require('playwright');
const h = require('./harness');
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);
const POLL = 800;
const url = h.URL + (h.URL.includes('?') ? '&' : '?') + 'poll=' + POLL;
const inColumn = (p, title, col) => p.locator(`section[aria-label="${col}"] .task-card`, { hasText: title }).count();

(async () => {
  h.reset();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 820 } });
  await h.routeAssets(ctx);
  const a = await ctx.newPage();
  await a.goto(url); await a.waitForSelector('#auth-form');
  await h.demoLogin(a, 'Aruzhan Bekova'); await a.waitForSelector('.task-card');
  const other = await ctx.newPage();                       // same browser = same session (a teammate stand-in)
  await other.goto(url); await other.waitForSelector('.task-card');
  const move = (title, status) => other.evaluate(async ([t, s]) => {
    const task = (await api.listTasks('ws_demo')).find(x => x.title.startsWith(t));
    await api.updateTask('ws_demo', task.id, { status: s });
  }, [title, status]);

  await move('Prepare final demo script', 'in_progress');
  await a.waitForTimeout(POLL * 2.5);
  ok('a teammate\'s move appears without reload', await inColumn(a, 'Prepare final demo script', 'In Progress') === 1);
  ok('board shows when it was last updated', /Updated/.test(await a.textContent('#sync-label')));

  await a.click('text=New Task'); await a.fill('#tm-title', 'Half-typed task');
  await move('Usability test', 'review');
  await a.waitForTimeout(POLL * 2.5);
  ok('no update while a modal is open', await inColumn(a, 'Usability test', 'To Do') === 1);
  ok('typed text in the modal is kept', (await a.inputValue('#tm-title')) === 'Half-typed task');
  await a.keyboard.press('Escape');
  await a.waitForTimeout(POLL * 2.5);
  ok('update arrives after the modal closes', await inColumn(a, 'Usability test', 'Review') === 1);

  await a.evaluate(() => {
    window.__calls = 0; const orig = api.listTasks.bind(api);
    api.listTasks = (...args) => { window.__calls++; return orig(...args); };
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
  });
  await a.waitForTimeout(POLL * 3);
  ok('hidden tab does not poll', (await a.evaluate(() => window.__calls)) === 0, String(await a.evaluate(() => window.__calls)));
  await a.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
  await a.waitForTimeout(300);
  ok('returning to the tab refreshes at once', (await a.evaluate(() => window.__calls)) >= 1);

  await b.close();
  console.log(results.join('\n'));
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
