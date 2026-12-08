/** Onboarding checklist for a new workspace: invite team → first task → assign a teammate; hidden for observers. */
const { chromium } = require('playwright');
const h = require('./harness');
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);
const step = (p, n) => p.getAttribute(`#onboarding [data-step="${n}"]`, 'data-done');

(async () => {
  h.reset();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 820 } });
  await h.routeAssets(ctx);
  const p = await ctx.newPage();
  await p.goto(h.URL); await p.waitForSelector('#auth-form');
  await p.click('text=Register'); await p.fill('#au-name', 'Olivia Owner'); await p.fill('#au-email', 'olivia@uni.kz'); await p.fill('#au-pass', 'password123');
  await p.click('#auth-form button[type=submit]'); await p.waitForSelector('text=Start your group workspace');
  await p.click('text=Create workspace'); await p.fill('#cw-name', 'Fresh Team'); await p.click('#create-ws-form button[type=submit]');
  await p.waitForSelector('#onboarding');
  ok('new workspace shows the onboarding checklist', await p.isVisible('#onboarding'));
  const code = await p.evaluate(() => store.workspace.inviteCode);
  ok('step 1 shows the invite code with a Copy button', (await p.textContent('#onboarding')).includes(code) && await p.isVisible('#onboarding button:has-text("Copy")'));
  ok('nothing is done yet', (await step(p, 1)) === 'false' && (await step(p, 2)) === 'false' && (await step(p, 3)) === 'false');

  await p.click('#onboarding button:has-text("Create task")'); await p.fill('#tm-title', 'First task'); await p.click('#task-modal-form button[type=submit]');
  await p.waitForSelector('.task-card');
  ok('step 2 ticks after the first task', (await step(p, 2)) === 'true');

  // A teammate and an instructor join (API calls in the same browser, then the owner's session is restored).
  const ids = await p.evaluate(async (code) => {
    const owner = TaskPulseTokenStore.get();
    await api.register({ fullName: 'Tom Teammate', email: 'tom@uni.kz', password: 'password123', accountRole: 'student' });
    const tom = (await api.getMe()).id;
    await api.joinWorkspace({ inviteCode: code, projectRole: 'DEV' });
    await api.register({ fullName: 'Ida Instructor', email: 'ida@uni.kz', password: 'password123', accountRole: 'instructor' });
    await api.joinWorkspace({ inviteCode: code });
    const ida = TaskPulseTokenStore.get();
    TaskPulseTokenStore.set(owner);
    return { tom, ida };
  }, code);
  await p.reload(); await p.waitForSelector('#onboarding');
  ok('step 1 ticks when a teammate joins', (await step(p, 1)) === 'true');

  await p.evaluate(async (tom) => {
    const t = (await api.listTasks(store.wsId))[0];
    await api.updateTask(store.wsId, t.id, { raci: { ...t.raci, responsibleId: tom } });
  }, ids.tom);
  await p.reload(); await p.waitForSelector('.task-card'); await p.waitForTimeout(300);
  ok('checklist disappears when all steps are done', !(await p.isVisible('#onboarding')));

  // Observers never see it; Hide is remembered.
  await p.evaluate(async () => { await api.createWorkspace({ name: 'Second Team', courseCode: 'X', projectRole: 'PM' }); });
  await p.reload(); await p.waitForSelector('#ws-select');
  const second = await p.evaluate(() => store.workspaces.find(w => w.name === 'Second Team').id);
  await p.selectOption('#ws-select', second); await p.waitForSelector('#onboarding');
  await p.click('#onboarding button:has-text("Hide")'); await p.reload(); await p.waitForSelector('.kanban-col');
  ok('Hide is remembered for that workspace', !(await p.isVisible('#onboarding')));
  await p.evaluate((ida) => TaskPulseTokenStore.set(ida), ids.ida);
  await p.reload(); await p.waitForSelector('nav[aria-label="Sections"]');
  await p.click('nav >> text=Kanban Board'); await p.waitForSelector('.kanban-col');
  ok('observers never see the checklist', !(await p.isVisible('#onboarding')));

  await b.close();
  console.log(results.join('\n'));
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
