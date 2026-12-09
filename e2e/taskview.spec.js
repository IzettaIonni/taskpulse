/** Task view (read before edit), one-click delete with Undo, Undo after a move. */
const { chromium } = require('playwright');
const h = require('./harness');
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);
const strip = (t) => ({ title: t.title, description: t.description, status: t.status, priority: t.priority, dueDate: t.dueDate, raci: t.raci });

(async () => {
  h.reset();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 820 } });
  await h.routeAssets(ctx);
  const p = await ctx.newPage();
  await p.goto(h.URL); await p.waitForSelector('#auth-form');
  await h.demoLogin(p, 'Aruzhan Bekova'); await p.waitForSelector('.task-card');
  await p.waitForFunction(() => !store.loadingWs && ui.pending === 0);

  await p.locator('.task-card', { hasText: 'Kanban board with RACI' }).locator('h4').click();
  await p.waitForSelector('#task-view');
  const view = await p.textContent('#task-view');
  ok('clicking a card opens a read-only view', !(await p.$('#task-modal-form')));
  ok('view shows status, priority and due date', /In Progress/.test(view) && /Critical/i.test(view) && /Due/.test(view));
  ok('view names R, A, C and I', /Responsible[\s\S]*Daniyar Seitkali/.test(view) && /Consulted[\s\S]*Madina Akhmetova/.test(view) && /Informed[\s\S]*Timur Zhakupov/.test(view));
  ok('view shows the full description', view.includes('needed a second design pass.'));
  await p.click('#task-view button:has-text("Edit")'); await p.waitForSelector('#task-modal-form');
  ok('Edit switches to the form', (await p.inputValue('#tm-title')).startsWith('Kanban board with RACI'));
  await p.keyboard.press('Escape');

  // One-click delete + Undo restores an identical task.
  const before = await p.evaluate(async () => (await api.listTasks('ws_demo')).find(t => t.title.startsWith('Usability test')));
  await p.locator('.task-card', { hasText: 'Usability test' }).locator('h4').click(); await p.waitForSelector('#task-view');
  await p.click('#btn-delete-task'); await p.waitForTimeout(400);
  ok('delete is one click', !(await p.isVisible('.task-card:has-text("Usability test")')));
  await p.click('#toast-container button:has-text("Undo")'); await p.waitForFunction(() => ui.pending === 0); await p.waitForTimeout(400);
  const after = await p.evaluate(async () => (await api.listTasks('ws_demo')).find(t => t.title.startsWith('Usability test')));
  ok('Undo restores the same task content', !!after && JSON.stringify(strip(after)) === JSON.stringify(strip(before)));
  ok('restored task is back on the board', await p.isVisible('.task-card:has-text("Usability test")'));

  // Undo after a move.
  await p.locator('.task-card', { hasText: 'Prepare final demo script' }).locator('[aria-label="Move right"]').click();
  await p.waitForFunction(() => ui.pending === 0); await p.waitForTimeout(300);
  await p.click('#toast-container button:has-text("Undo")'); await p.waitForFunction(() => ui.pending === 0); await p.waitForTimeout(400);
  ok('Undo moves the card back', await p.locator('section[aria-label="To Do"] .task-card', { hasText: 'Prepare final demo script' }).count() === 1);

  // Observers: view only.
  await p.click('header button:has-text("Aruzhan Bekova")'); await p.click('text=Sign out'); await p.waitForSelector('#auth-form');
  await h.demoLogin(p, 'Elena Kim'); await p.waitForSelector('nav[aria-label="Sections"]');
  await p.click('nav >> text=Kanban Board'); await p.waitForSelector('.task-card');
  await p.locator('.task-card').first().locator('h4').click(); await p.waitForSelector('#task-view');
  ok('observers get no Edit or Delete', !(await p.isVisible('#task-view button:has-text("Edit")')) && !(await p.$('#btn-delete-task')));

  await b.close();
  console.log(results.join('\n'));
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
