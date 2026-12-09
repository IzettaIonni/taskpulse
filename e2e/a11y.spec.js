/** Accessibility: axe-core on every main screen (no critical/serious), modal focus trap and focus restore. */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const h = require('./harness');

const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);

async function axeCheck(p, label) {
  // Screens fade while data loads (opacity-60); audit the settled screen, not the transition.
  await p.waitForFunction(() => !store.loadingWs && !(store.teams && store.teams.loading) && ui.pending === 0);
  await p.waitForTimeout(250);
  await p.addScriptTag({ content: AXE });
  const bad = await p.evaluate(async (dbg) => (await axe.run(document, { resultTypes: ['violations'] })).violations
    .filter(v => v.impact === 'critical' || v.impact === 'serious')
    .map(v => `${v.id}×${v.nodes.length}: ` + (dbg
      ? v.nodes.map(n => `${n.target.join(' ')} {${(n.any[0] && n.any[0].data && [n.any[0].data.fgColor, n.any[0].data.bgColor, n.any[0].data.contrastRatio].join(' ')) || ''}} ${n.html.slice(0, 90)}`).join(' ;; ')
      : v.nodes[0].target.join(' '))), !!process.env.A11Y_DEBUG);
  ok(`axe ${label}: no critical/serious`, bad.length === 0, bad.join(' | '));
}

(async () => {
  h.reset();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 820 } });
  await h.routeAssets(ctx);
  const p = await ctx.newPage();
  await p.goto(h.URL); await p.waitForSelector('#auth-form');
  await axeCheck(p, 'auth');
  await p.click('text=Forgot password?'); await p.waitForSelector('#forgot-form');
  await axeCheck(p, 'forgot password');
  await p.evaluate(() => { location.hash = '#/reset/' + 'x'.repeat(43); }); await p.waitForSelector('#reset-form');
  await axeCheck(p, 'reset password');
  await p.click('text=Back to sign in'); await p.waitForSelector('#auth-form');

  await h.demoLogin(p, 'Aruzhan Bekova'); await p.waitForSelector('.task-card');
  await axeCheck(p, 'board');

  await p.click('text=New Task'); await p.waitForSelector('#task-modal-form');
  await axeCheck(p, 'task modal');
  let escaped = 0;
  for (let i = 0; i < 25; i++) { await p.keyboard.press('Tab'); if (!(await p.evaluate(() => !!document.activeElement.closest('#modal-root')))) escaped++; }
  for (let i = 0; i < 10; i++) { await p.keyboard.press('Shift+Tab'); if (!(await p.evaluate(() => !!document.activeElement.closest('#modal-root')))) escaped++; }
  ok('focus stays inside the modal (Tab and Shift+Tab)', escaped === 0, `${escaped} escapes`);
  await p.keyboard.press('Escape');
  ok('focus returns to the button that opened the modal', await p.evaluate(() => (document.activeElement.textContent || '').includes('New Task')));

  await p.click('button[title="Team & settings"]'); await p.waitForSelector('#modal-root [role=dialog]');
  await axeCheck(p, 'team modal'); await p.keyboard.press('Escape');

  await p.click('nav >> text=Peer Review'); await p.waitForSelector('text=Submit review');
  await axeCheck(p, 'peer review');
  await p.click('nav >> text=Instructor View'); await p.waitForSelector('text=Progress by member');
  await axeCheck(p, 'instructor view (student preview)');

  await p.click('header button:has-text("Aruzhan Bekova")'); await p.click('text=Sign out'); await p.waitForSelector('#auth-form');
  await h.demoLogin(p, 'Elena Kim'); await p.waitForSelector('h1:has-text("All teams")');
  await axeCheck(p, 'all teams');

  await b.close();
  console.log(results.join('\n'));
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
