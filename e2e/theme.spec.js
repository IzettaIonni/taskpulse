/** Dark theme: System / Light / Dark in the profile menu, remembered; axe passes in dark. */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const h = require('./harness');
const AXE = fs.readFileSync(path.join(h.ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);
const settled = (p) => p.waitForFunction(() => !store.loadingWs && ui.pending === 0);
const isDark = (p) => p.evaluate(() => document.documentElement.classList.contains('dark'));

async function axeSerious(p) {
  await settled(p); await p.waitForTimeout(250);
  await p.addScriptTag({ content: AXE });
  return p.evaluate(async () => (await axe.run(document, { resultTypes: ['violations'] })).violations
    .filter(v => v.impact === 'critical' || v.impact === 'serious')
    .map(v => `${v.id}×${v.nodes.length}: ${v.nodes.slice(0, 3).map(n => n.target.join(' ') + ' ' + ((n.any[0] && n.any[0].data && [n.any[0].data.fgColor, n.any[0].data.bgColor].join('/')) || '')).join(' ;; ')}`));
}
async function pick(p, label) {
  if (!(await p.isVisible('[role=group][aria-label="Theme"]'))) await p.click('header button:has-text("Aruzhan Bekova")');
  await p.click(`[role=group][aria-label="Theme"] button:has-text("${label}")`);
  await p.waitForTimeout(100);
}

(async () => {
  h.reset();
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 820 }, colorScheme: 'light' });
  await h.routeAssets(ctx);
  const p = await ctx.newPage();
  await p.goto(h.URL); await p.waitForSelector('#auth-form');
  await h.demoLogin(p, 'Aruzhan Bekova'); await p.waitForSelector('.task-card'); await settled(p);
  ok('light by default on a light system', !(await isDark(p)));

  await pick(p, 'Dark');
  ok('Dark sets html.dark', await isDark(p));
  ok('the menu marks the active choice', (await p.getAttribute('[role=group][aria-label="Theme"] button:has-text("Dark")', 'aria-pressed')) === 'true');
  await p.keyboard.press('Escape');
  let bad = await axeSerious(p);
  ok('axe board (dark): no critical/serious', bad.length === 0, bad.join(' | '));
  await p.click('text=New Task'); await p.waitForSelector('#task-modal-form');
  bad = await axeSerious(p);
  ok('axe task modal (dark): no critical/serious', bad.length === 0, bad.join(' | '));
  await p.keyboard.press('Escape');
  await p.locator('.task-card').first().locator('h4').click(); await p.waitForSelector('#task-view');
  bad = await axeSerious(p);
  ok('axe task view (dark): no critical/serious', bad.length === 0, bad.join(' | '));
  await p.keyboard.press('Escape');
  await p.click('nav >> text=Peer Review'); await settled(p);
  bad = await axeSerious(p);
  ok('axe peer review (dark): no critical/serious', bad.length === 0, bad.join(' | '));
  await p.click('nav >> text=Instructor View'); await settled(p);
  bad = await axeSerious(p);
  ok('axe instructor view (dark): no critical/serious', bad.length === 0, bad.join(' | '));

  await p.reload(); await p.waitForSelector('nav[aria-label="Sections"]'); // the address keeps the Instructor tab
  ok('the choice survives a reload', await isDark(p));

  await pick(p, 'System');
  ok('System follows a light OS', !(await isDark(p)));
  await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(100);
  ok('System follows the OS when it changes', await isDark(p));
  await pick(p, 'Light');
  ok('Light wins over a dark OS', !(await isDark(p)));

  // Signed out on a dark OS: the sign-in page is dark too and accessible.
  const ctx2 = await b.newContext({ viewport: { width: 1366, height: 820 }, colorScheme: 'dark' });
  await h.routeAssets(ctx2);
  const p2 = await ctx2.newPage();
  await p2.goto(h.URL); await p2.waitForSelector('#auth-form');
  ok('a dark OS gives a dark sign-in page', await isDark(p2));
  bad = await axeSerious(p2);
  ok('axe sign-in (dark): no critical/serious', bad.length === 0, bad.join(' | '));
  await ctx2.close();

  await b.close();
  console.log(results.join('\n'));
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
