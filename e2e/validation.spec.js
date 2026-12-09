const { chromium } = require('playwright');
const fs = require('fs');
const h = require('./harness');
const URL = h.URL;
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);

(async () => {
  h.reset();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
  await h.routeAssets(ctx);
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const shot = (n) => p.screenshot({ path: `${__dirname}/shots/${n}.png` });
  const invalid = (sel) => p.$eval(sel, el => el.classList.contains('field-invalid') && el.getAttribute('aria-invalid') === 'true');
  const box = (form) => p.textContent(`${form} [data-form-error]`);
  const boxVisible = (form) => p.isVisible(`${form} [data-form-error]`);

  await p.goto(URL); await p.waitForSelector('#auth-form');

  // 1. Empty submit → both fields, inline messages, summary, no native tooltip
  await p.click('#auth-form button[type=submit]'); await p.waitForTimeout(150);
  ok('empty login: email highlighted', await invalid('#au-email'));
  ok('empty login: password highlighted', await invalid('#au-pass'));
  ok('empty login: inline message under email', (await p.textContent('#au-email-error')).includes('Enter your email'));
  ok('empty login: summary box', (await box('#auth-form')).includes('2 highlighted fields'));
  ok('empty login: focus on first invalid', await p.evaluate(() => document.activeElement.id === 'au-email'));

  // 2. Bad email format
  await p.fill('#au-email', 'not-an-email');
  ok('typing clears that field', !(await invalid('#au-email')));
  await p.fill('#au-pass', 'x'); await p.click('#auth-form button[type=submit]'); await p.waitForTimeout(150);
  ok('bad email format flagged', (await p.textContent('#au-email-error')).includes('doesn’t look like an email'));

  // 3. Wrong password (server) → both fields linked, password cleared + focused
  await p.fill('#au-email', 'pm@demo.test'); await p.fill('#au-pass', 'wrongpass');
  await p.click('#auth-form button[type=submit]'); await p.waitForSelector('#auth-form [data-form-error]:not(.hidden)');
  ok('wrong password: message', (await box('#auth-form')).includes('Incorrect email or password'));
  ok('wrong password: email + password highlighted', (await invalid('#au-email')) && (await invalid('#au-pass')));
  ok('wrong password: password cleared & focused', await p.evaluate(() => document.activeElement.id === 'au-pass' && document.activeElement.value === ''));
  ok('wrong password: email kept', (await p.inputValue('#au-email')) === 'pm@demo.test');
  ok('wrong password: box shakes', await p.$eval('#auth-form [data-form-error]', el => el.classList.contains('shake')));
  await shot('10-wrong-password');
  await p.type('#au-pass', 'd');
  ok('typing new password clears both + hides box', !(await invalid('#au-email')) && !(await invalid('#au-pass')) && !(await boxVisible('#auth-form')));

  // 4. Register: short password, existing email
  await p.click('text=Register');
  await p.fill('#au-name', 'A'); await p.fill('#au-email', 'pm@demo.test'); await p.fill('#au-pass', 'abc');
  await p.click('#auth-form button[type=submit]'); await p.waitForTimeout(150);
  ok('register: short name flagged', await invalid('#au-name'));
  ok('register: password counter', (await p.textContent('#au-pass-error')).includes('3/8'));
  await shot('11-register-errors');
  await p.fill('#au-name', 'Some Student'); await p.fill('#au-pass', 'longenough1');
  await p.click('#auth-form button[type=submit]'); await p.waitForSelector('#au-email-error');
  ok('register: EMAIL_TAKEN shown under email', (await p.textContent('#au-email-error')).includes('already registered'));

  // 5. Join: bad format, not found
  await p.click('text=Sign In'); await h.demoLogin(p, 'Aruzhan Bekova'); await p.waitForSelector('.task-card');
  await p.click('header >> text=Join'); await p.fill('#jw-code', 'abc');
  await p.click('#join-ws-form button[type=submit]'); await p.waitForTimeout(150);
  ok('join: bad format flagged', (await p.textContent('#jw-code-error')).includes('not a valid code'));
  await p.fill('#jw-code', 'TP-ZZZZ'); await p.click('#join-ws-form button[type=submit]'); await p.waitForSelector('#jw-code-error');
  ok('join: not found under field', (await p.textContent('#jw-code-error')).includes('No workspace uses this code'));
  await shot('12-join-not-found');
  await p.keyboard.press('Escape');

  // 6. Task: empty title + empty date
  await p.click('text=New Task'); await p.fill('#tm-due', '');
  await p.click('#task-modal-form button[type=submit]'); await p.waitForTimeout(150);
  ok('task: title + date highlighted', (await invalid('#tm-title')) && (await invalid('#tm-due')));
  ok('task: summary says 2 fields', (await box('#task-modal-form')).includes('2 highlighted fields'));
  await shot('13-task-errors');
  await p.keyboard.press('Escape');

  // 7. Server-side task error → mapped to RACI field (force via API with observer as R)
  const mapped = await p.evaluate(async () => {
    try { await api.createTask('ws_demo', { title: 't', dueDate: '2026-12-10', raci: { responsibleId: 'u_demo_inst', accountableId: 'u_demo_pm', consultedIds: [], informedIds: [] } }); }
    catch (e) { return apiErrorToFields(e); }
  });
  ok('API raci error → raciR field', mapped && typeof mapped.raciR === 'string', JSON.stringify(mapped));

  // 8. Error toast prominent
  await p.evaluate(() => showToast('Example failure', 'error')); await p.waitForTimeout(100);
  ok('error toast has title', await p.isVisible('#toast-container >> text=Action failed'));

  ok('no JS errors', errs.length === 0, errs.join(' | '));
  console.log(results.join('\n')); await b.close();
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
