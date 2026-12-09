const { chromium } = require('playwright');
const fs = require('fs');
const h = require('./harness');
const URL = h.URL;
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);

(async () => {
  h.reset();
  fs.mkdirSync(__dirname + '/shots', { recursive: true });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1400, height: 900 } });
  await h.routeAssets(ctx);
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/ERR_|Failed to load/.test(m.text())) errs.push(m.text()); });
  const shot = (n) => p.screenshot({ path: `${__dirname}/shots/${n}.png` });

  await p.goto(URL); await p.waitForSelector('#auth-form'); await shot('01-auth');
  ok('no CDN stylesheet in index.html', !fs.readFileSync(require('path').join(h.ROOT, 'index.html'), 'utf8').includes('cdn.tailwindcss.com'));
  ok('page is styled without any CDN', (await p.$eval('#auth-form button[type=submit]', el => getComputedStyle(el).borderTopLeftRadius)) !== '0px');
  ok('favicon is declared', await p.$('link[rel="icon"]') !== null);
  ok('auth screen renders', h.TARGET === 'mock' ? await p.isVisible('text=Try the demo') : await p.isVisible('#auth-form'));

  await p.fill('#au-email', 'pm@demo.test'); await p.fill('#au-pass', 'wrong'); await p.click('#auth-form button[type=submit]');
  await p.waitForSelector('#auth-form [data-form-error]:not(.hidden)');
  ok('wrong password shows error', (await p.textContent('#auth-form [data-form-error]')).includes('Incorrect'));

  await h.demoLogin(p, 'Aruzhan Bekova'); await p.waitForSelector('.task-card');
  {
    const footer = await p.textContent('footer');
    ok('backend mode matches TARGET', h.TARGET === 'http' ? footer.includes('API: ' + h.API_BASE) : footer.includes('Mock backend'), footer.trim().slice(-60));
  }
  ok('board shows 7 sample tasks', (await p.$$('.task-card')).length === 7);
  ok('overdue highlighted', (await p.locator('.task-card:has-text("Overdue")').count()) >= 1);
  await shot('02-board');

  await p.click('text=New Task'); await p.fill('#tm-title', 'E2E task'); await p.fill('#tm-due', '2026-12-05');
  await p.click('#task-modal-form button[type=submit]'); await p.waitForSelector('text=E2E task');
  ok('create task', (await p.$$('.task-card')).length === 8);

  await p.click('text=New Task'); await p.click('#task-modal-form button[type=submit]');
  ok('empty title blocked', /title/i.test(await p.textContent('#task-modal-form [data-form-error]')));
  await p.keyboard.press('Escape');

  await p.locator('.task-card', { hasText: 'E2E task' }).locator('[aria-label="Move right"]').click(); await p.waitForTimeout(500);
  ok('move task to In Progress', await p.locator('section[aria-label="In Progress"] .task-card', { hasText: 'E2E task' }).count() === 1);

  {
    const a = await p.locator('.task-card', { hasText: 'E2E task' }).boundingBox();
    const d = await p.locator('section[aria-label="Done"]').boundingBox();
    await p.mouse.move(a.x + 20, a.y + 20); await p.mouse.down();
    await p.mouse.move(a.x + 40, a.y + 40, { steps: 5 });
    await p.mouse.move(d.x + d.width / 2, d.y + 60, { steps: 20 }); await p.mouse.up();
    await p.waitForTimeout(600);
  }
  ok('drag task to Done', await p.locator('section[aria-label="Done"] .task-card', { hasText: 'E2E task' }).count() === 1);

  await p.locator('.task-card', { hasText: 'E2E task' }).locator('h4').click();
  ok('completedAt set by backend', (await p.textContent('#modal-root')).includes('Completed'));
  await p.click('#btn-delete-task'); await p.waitForTimeout(400);
  ok('delete task (one click, undo offered)', (await p.$$('.task-card')).length === 7);

  await p.click('nav >> text=Peer Review'); await p.waitForSelector('text=Submit review');
  await shot('03-peer');
  await p.locator('button:has-text("Submit review")').first().click(); await p.waitForTimeout(700);
  ok('peer review submitted', await p.isVisible('text=1 / 3 submitted'));

  await p.click('nav >> text=Instructor View'); await p.waitForSelector('text=Progress by member');
  ok('student sees no comments', await p.isVisible('text=Visible to instructors (observers) only.'));
  await shot('04-instructor-preview');

  await p.click('button[title="Team & settings"]');
  const code = ((await p.textContent('#modal-root')).match(/TP-[A-Z0-9]{4}/) || [''])[0];
  ok('roster shows invite code', code === 'TP-DEMO', code); await p.keyboard.press('Escape');

  await p.click('header button:has-text("Aruzhan Bekova")'); await p.click('text=Sign out'); await p.waitForSelector('#auth-form');
  await p.click('text=Register'); await p.fill('#au-name', 'Test Student'); await p.fill('#au-email', 'test@uni.kz'); await p.fill('#au-pass', 'secret123');
  await p.click('#auth-form button[type=submit]'); await p.waitForSelector('text=Start your group workspace');
  ok('new user sees empty state', true); await shot('05-empty');
  await p.click('text=Join with code'); await p.fill('#jw-code', 'tp-demo'); await p.selectOption('#jw-role', 'DEV');
  await p.click('#join-ws-form button[type=submit]'); await p.waitForSelector('.task-card');
  ok('join by invite code (case-insensitive)', (await p.$$('.task-card')).length === 7);

  const full = await p.evaluate(async () => {
    const reg = async (i) => {
      await api.logout();
      await api.register({ fullName: 'Filler ' + i, email: `f${i}@x.kz`, password: 'password1', accountRole: 'student' });
      return api.joinWorkspace({ inviteCode: 'TP-DEMO', projectRole: 'OTHER' }).then(() => 'joined', e => e.code);
    };
    return [await reg(1), await reg(2)];
  });
  ok('seat limit 6 → WORKSPACE_FULL', full[0] === 'joined' && full[1] === 'WORKSPACE_FULL', full.join(','));

  const rules = await p.evaluate(async () => {
    const r = {};
    const raci = (R, A) => ({ responsibleId: R, accountableId: A, consultedIds: [], informedIds: [] });
    await api.logout(); await api.login({ email: 'dev@demo.test', password: 'demo1234' });
    r.selfReview = await api.submitPeerReview('ws_demo', { revieweeId: 'u_demo_dev', technical: 5, communication: 5, reliability: 5 }).then(() => 'ok', e => e.code);
    r.observerAsR = await api.createTask('ws_demo', { title: 'x', dueDate: '2026-12-10', raci: raci('u_demo_inst', 'u_demo_pm') }).then(() => 'ok', e => e.code);
    r.badDate = await api.createTask('ws_demo', { title: 'x', dueDate: '2026-02-30', raci: raci('u_demo_dev', 'u_demo_pm') }).then(() => 'ok', e => e.code);
    r.dupReview1 = await api.submitPeerReview('ws_demo', { revieweeId: 'u_demo_ux', technical: 4, communication: 4, reliability: 4 }).then(() => 'ok', e => e.code);
    r.dupReview2 = await api.submitPeerReview('ws_demo', { revieweeId: 'u_demo_ux', technical: 4, communication: 4, reliability: 4 }).then(() => 'ok', e => e.code);
    r.foreignWs = await api.getWorkspace('ws_nope').then(() => 'ok', e => e.code);
    r.studentSummaryComments = (await api.getPeerReviewSummary('ws_demo')).comments.length;
    await api.logout(); await api.login({ email: 'instructor@demo.test', password: 'demo1234' });
    r.instructorWrite = await api.createTask('ws_demo', { title: 'x', dueDate: '2026-12-10', raci: raci('u_demo_dev', 'u_demo_pm') }).then(() => 'ok', e => e.code);
    r.instructorCreateWs = await api.createWorkspace({ name: 'zz', courseCode: 'x', projectRole: 'PM' }).then(() => 'ok', e => e.code);
    r.instructorComments = (await api.getPeerReviewSummary('ws_demo')).comments.length;
    r.noReviewerIds = !JSON.stringify(await api.getPeerReviewSummary('ws_demo')).includes('reviewerId');
    r.myReviewsNoReviewerId = !JSON.stringify(await api.listMyPeerReviews('ws_demo')).includes('reviewerId');
    await api.logout(); r.noToken = await api.getMe().then(() => 'ok', e => e.code);
    return r;
  });
  const exp = {
    selfReview: 'SELF_REVIEW', observerAsR: 'VALIDATION_ERROR', badDate: 'VALIDATION_ERROR', dupReview1: 'ok',
    dupReview2: 'ALREADY_REVIEWED', foreignWs: 'NOT_FOUND', studentSummaryComments: 0, instructorWrite: 'READ_ONLY_OBSERVER',
    instructorCreateWs: 'FORBIDDEN', instructorComments: 6, noReviewerIds: true, myReviewsNoReviewerId: true, noToken: 'UNAUTHORIZED'
  };
  for (const k of Object.keys(exp)) ok('rule ' + k, rules[k] === exp[k], `got ${rules[k]}`);

  await p.goto(h.URL); await p.waitForSelector('#auth-form'); // a clean address: a kept #/ws/... link would win over the landing tab
  await h.demoLogin(p, 'Elena Kim'); await p.waitForSelector('h1:has-text("All teams")'); ok('instructor lands on All Teams', true); await p.click('nav >> text=Instructor View'); await p.waitForSelector('text=Progress by member');
  ok('instructor lands on Instructor View, read-only banner', await p.isVisible('text=You are an observer'));
  ok('instructor sees anonymous comments', (await p.locator('text=Tech 4/5').count()) >= 1);
  await shot('06-instructor');
  await p.click('nav >> text=Kanban Board'); await p.waitForSelector('.task-card');
  ok('instructor has no New Task / move buttons', !(await p.isVisible('text=New Task')) && (await p.$$('[aria-label="Move right"]')).length === 0);

  await p.reload(); await p.waitForSelector('.task-card'); ok('session survives reload', true);

  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300);
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  ok('no horizontal scroll on phone', !overflow); await shot('07-mobile');

  // HttpApi against an unreachable server → friendly error, no crash
  const p2 = await ctx.newPage();
  p2.on('pageerror', e => errs.push('p2 ' + e.message));
  await p2.goto(h.PAGE + '?api=http&base=http://127.0.0.1:9/api/v1'); await p2.waitForSelector('#auth-form');
  await p2.fill('#au-email', 'a@b.kz'); await p2.fill('#au-pass', 'whatever1'); await p2.click('#auth-form button[type=submit]');
  await p2.waitForSelector('#auth-form [data-form-error]:not(.hidden)');
  ok('http mode: network error shown', (await p2.textContent('#auth-form [data-form-error]')).includes('Cannot reach'));
  ok('http mode: no demo accounts', !(await p2.isVisible('text=Try the demo')));

  ok('no JS errors', errs.length === 0, errs.join(' | '));
  console.log(results.join('\n'));
  await b.close();
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
