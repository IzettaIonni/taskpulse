/** Hash routing: shareable links (#/ws/<id>/<tab>, #/ws/<id>/task/<taskId>) and the Back button. */
const { chromium } = require('playwright');
const h = require('./harness');
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);
const hash = (p) => p.evaluate(() => location.hash);
const settled = (p) => p.waitForFunction(() => !store.loadingWs && ui.pending === 0);
const current = (p) => p.evaluate(() => (document.querySelector('nav[aria-label="Sections"] [aria-current="page"]') || {}).textContent || '');

(async () => {
  h.reset();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 820 } });
  await h.routeAssets(ctx);
  const p = await ctx.newPage();
  await p.goto(h.URL); await p.waitForSelector('#auth-form');
  await h.demoLogin(p, 'Aruzhan Bekova'); await p.waitForSelector('.task-card'); await settled(p);
  ok('the board has its own address', (await hash(p)) === '#/ws/ws_demo/board', await hash(p));

  await p.click('nav >> text=Peer Review'); await settled(p);
  ok('a tab click changes the address', (await hash(p)) === '#/ws/ws_demo/peer', await hash(p));
  await p.click('nav >> text=Instructor View'); await settled(p);
  await p.goBack(); await settled(p); await p.waitForTimeout(200);
  ok('Back returns to the previous tab', (await hash(p)) === '#/ws/ws_demo/peer' && /Peer Review/.test(await current(p)), await current(p));
  await p.goBack(); await settled(p); await p.waitForTimeout(200);
  ok('Back again returns to the board', /Kanban Board/.test(await current(p)) && await p.isVisible('.task-card'));

  await p.locator('.task-card', { hasText: 'Kanban board with RACI' }).locator('h4').click(); await p.waitForSelector('#task-view');
  ok('an open task has its own address', (await hash(p)) === '#/ws/ws_demo/task/t_demo_5', await hash(p));
  await p.keyboard.press('Escape');
  ok('closing the task restores the tab address', (await hash(p)) === '#/ws/ws_demo/board', await hash(p));

  // A shared task link opened in a fresh tab (already signed in) shows that task.
  const p2 = await ctx.newPage();
  await p2.goto(h.URL.replace(/#.*$/, '') + '#/ws/ws_demo/task/t_demo_5'); await p2.waitForSelector('#task-view'); 
  ok('a task link opens that task', (await p2.textContent('#task-view')).includes('Kanban board with RACI'));
  await p2.close();

  // A link opened before signing in is kept and applied after login.
  const ctx2 = await b.newContext({ viewport: { width: 1366, height: 820 } });
  await h.routeAssets(ctx2);
  const p3 = await ctx2.newPage();
  await p3.goto(h.URL.replace(/#.*$/, '') + '#/ws/ws_demo/peer'); await p3.waitForSelector('#auth-form');
  await h.demoLogin(p3, 'Aruzhan Bekova'); await settled(p3); await p3.waitForTimeout(200);
  ok('a link survives the sign-in', /Peer Review/.test(await current(p3)) && (await hash(p3)) === '#/ws/ws_demo/peer', await hash(p3));

  // Unknown ids fall back to the board with a message.
  await p3.evaluate(() => { location.hash = '#/ws/ws_demo/task/t_missing'; }); await p3.waitForTimeout(500);
  ok('unknown task → board and a toast', /Kanban Board/.test(await current(p3)) && /not found/i.test(await p3.textContent('#toast-container')) && !(await p3.$('#task-view')));
  await p3.evaluate(() => { location.hash = '#/ws/ws_nope/board'; }); await p3.waitForTimeout(500); await settled(p3);
  ok('unknown workspace → own board and a toast', (await hash(p3)) === '#/ws/ws_demo/board' && /workspace/i.test(await p3.textContent('#toast-container')), await hash(p3));
  await ctx2.close();

  await b.close();
  console.log(results.join('\n'));
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
