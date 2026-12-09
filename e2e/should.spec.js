const { chromium } = require('playwright');
const fs = require('fs');
const h = require('./harness');
const URL = h.URL;
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);

(async () => {
  h.reset();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 }, deviceScaleFactor: 2 });
  await h.routeAssets(ctx);
  // Fake Notification API: permission starts 'default', requestPermission grants; calls are recorded.
  await ctx.addInitScript(() => {
    window.__notes = JSON.parse(sessionStorage.getItem('__notes') || '[]');
    class FakeNotification {
      constructor(title, opts) { window.__notes.push({ title, body: opts && opts.body }); sessionStorage.setItem('__notes', JSON.stringify(window.__notes)); }
      close() {}
      static get permission() { return localStorage.getItem('__perm') || 'default'; }
      static requestPermission() { localStorage.setItem('__perm', 'granted'); return Promise.resolve('granted'); }
    }
    window.Notification = FakeNotification;
  });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const shot = (n) => p.screenshot({ path: `${__dirname}/shots/${n}.png` });
  const badge = async () => { const t = await p.locator('header button[aria-label^="Deadline reminders"] span').allTextContents(); return t.length ? Number(t[0]) : 0; };
  const login = async (label) => {
    await p.goto(URL); await p.waitForSelector('#auth-form, header');
    if (await p.isVisible('header button:has(div.rounded-full)')) { await p.click('header button:has(div.rounded-full)'); await p.click('text=Sign out'); await p.waitForSelector('#auth-form'); }
    await h.demoLogin(p, label); await p.waitForSelector('nav[aria-label="Sections"]');
  };

  await p.goto(URL); await p.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await p.reload();

  // ---------- Reminders ----------
  await login('Aruzhan Bekova'); await p.waitForSelector('.task-card');
  ok('PM: badge counts only own R tasks (0)', (await badge()) === 0);
  await p.click('header button[aria-label^="Deadline reminders"]');
  ok('PM: bell lists team alerts separately', await p.isVisible('text=Rest of the team (2)'));
  ok('PM: no own-task banner', !(await p.isVisible('text=Your tasks (you are R)')));

  await login('Daniyar Seitkali'); await p.waitForSelector('.task-card');
  ok('DEV: badge = 2 own alerts', (await badge()) === 2, String(await badge()));
  ok('DEV: banner shows overdue + due soon', (await p.textContent('[role=status]:has-text("Your tasks")')).includes('1 overdue and 1 due within 24 hours'));
  await shot('20-dev-banner');
  await p.click('text=Show only my tasks'); await p.waitForTimeout(150);
  const rOnly = await p.$$eval('.task-card', cs => cs.every(c => !!c.querySelector('[aria-label="Responsible: Daniyar Seitkali"]')));
  ok('DEV: "Show only my tasks" filters to R=me', rOnly && (await p.$$('.task-card')).length === 3, String((await p.$$('.task-card')).length));

  // desktop notifications
  await p.click('header button[aria-label^="Deadline reminders"]');
  await shot('21-bell');
  await p.click('header >> text=Enable'); await p.waitForTimeout(300);
  let notes = await p.evaluate(() => window.__notes);
  ok('DEV: desktop notifications for own tasks', notes.length === 2, notes.map(n => n.title).join(' | '));
  await p.reload(); await p.waitForSelector('.task-card'); await p.waitForTimeout(300);
  notes = await p.evaluate(() => window.__notes);
  ok('no duplicate notifications after reload', notes.length === 2, String(notes.length));

  // email reminders preference
  await p.click('header button:has-text("Daniyar Seitkali")'); await p.click('text=My profile');
  ok('profile shows desktop reminders on', await p.isVisible('text=Desktop reminders are on'));
  await p.uncheck('input[name=emailReminders]'); await p.click('#profile-form button[type=submit]'); await p.waitForTimeout(500);
  ok('emailReminders saved via PATCH /me', (await p.evaluate(() => api.getMe())).emailReminders === false);

  // ---------- Peer review sprints ----------
  await login('Aruzhan Bekova');
  await p.click('nav >> text=Peer Review'); await p.locator('button:has-text("Submit review")').first().click(); await p.waitForTimeout(500);
  await p.click('button[title="Team & settings"]'); await p.fill('#ws-sprint', 'Sprint 3'); await p.click('#ws-settings-form button[type=submit]'); await p.waitForTimeout(700);
  ok('new sprint started (toast)', await p.isVisible('text=Sprint 3 started'));
  ok('Sprint 3: progress reset to 0', await p.isVisible('text=0 / 3 submitted'));
  await p.selectOption('select[onchange^="selectReviewSprint"]', 'Sprint 2'); await p.waitForTimeout(500);
  ok('Sprint 2 view: closed banner', await p.isVisible('text=Sprint 2 is closed'));
  ok('Sprint 2 view: earlier review visible', await p.isVisible('text=1 / 3 submitted'));
  ok('Sprint 2 view: no submit buttons', (await p.locator('button:has-text("Submit review")').count()) === 0);
  await shot('22-closed-sprint');
  const closedErr = await p.evaluate(() => api.submitPeerReview('ws_demo', { revieweeId: 'u_demo_ux', sprint: 'Sprint 1', technical: 3, communication: 3, reliability: 3 }).then(() => 'ok', e => e.code));
  ok('API: review into closed sprint → SPRINT_CLOSED', closedErr === 'SPRINT_CLOSED', closedErr);
  const ws = await p.evaluate(() => api.getWorkspace('ws_demo'));
  ok('workspace.sprints history', JSON.stringify(ws.sprints) === '["Sprint 1","Sprint 2","Sprint 3"]', JSON.stringify(ws.sprints));

  // second team for the overview
  await p.evaluate(async () => { const w = await api.createWorkspace({ name: 'Healthy Team', courseCode: 'PjM 101', projectRole: 'PM' }); localStorage.setItem('__code', w.inviteCode); });
  const code = await p.evaluate(() => localStorage.getItem('__code'));

  // ---------- Instructor ----------
  await login('Elena Kim');
  await p.waitForSelector('h1:has-text("All teams")', { timeout: 15000 }).catch(() => {}); // the tab label matches 'text=All teams' before the overview loads
  ok('instructor lands on All Teams', await p.isVisible('h1:has-text("All teams")'));
  await p.click('header >> text=Join'); await p.fill('#jw-code', code); await p.click('#join-ws-form button[type=submit]');
  await p.click('nav >> text=All Teams'); await p.waitForSelector('tbody tr:has-text("Healthy Team")', { timeout: 8000 });
  const rows = await p.$$eval('tbody tr', trs => trs.map(t => t.textContent.replace(/\s+/g, ' ')));
  ok('overview lists 3 teams', rows.length === 3, String(rows.length));
  ok('demo team flagged "Needs attention" and sorted first', rows[0].includes('TaskPulse · Group 11') && rows[0].includes('Needs attention'));
  await shot('23-all-teams');
  await p.locator('tr:has-text("TaskPulse · Group 11") >> text=Open team').click();
  await p.waitForFunction(() => store.workspace && store.workspace.id === 'ws_demo' && !store.loadingWs); await p.waitForSelector('text=Progress by member');
  ok('Open team → Instructor View of that team', await p.isVisible('th:has-text("Reviews given")'));
  { const n = await p.locator('select[onchange^="selectReviewSprint"] option').count(); ok('instructor sees closed sprints via picker', n === 3, String(n) + ' ' + JSON.stringify(await p.evaluate(() => [store.workspace.name, store.workspace.sprints]))); }
  await shot('24-instructor-reviews-given');

  ok('no JS errors', errs.length === 0, errs.join(' | '));
  console.log(results.join('\n')); await b.close();
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
