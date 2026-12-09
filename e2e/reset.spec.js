/** Password reset: "Forgot password?" → link → new password; same answer for unknown emails; links work once. */
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const h = require('./harness');
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);

async function resetLink(p) {
  if (h.TARGET === 'mock') return p.evaluate(() => api.lastResetLink);
  await p.waitForTimeout(300); // the API sends the email after responding
  const lines = fs.readFileSync(h.RESET_FILE, 'utf8').trim().split('\n');
  const link = lines[lines.length - 1].split(' ')[1];
  return link.slice(link.indexOf('#'));
}
async function ask(p, email) {
  await p.click('text=Forgot password?'); await p.waitForSelector('#forgot-form');
  await p.fill('#fp-email', email); await p.click('#forgot-form button[type=submit]');
  await p.waitForSelector('#reset-sent');
  return (await p.textContent('#reset-sent')).replace(/\S+@\S+/g, '<email>');
}

(async () => {
  h.reset();
  try { fs.unlinkSync(h.RESET_FILE); } catch (e) { /* first run */ }
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1366, height: 820 } });
  await h.routeAssets(ctx);
  const p = await ctx.newPage();
  await p.goto(h.URL); await p.waitForSelector('#auth-form');

  const unknown = await ask(p, 'nobody@demo.test');
  await p.click('text=Back to sign in'); await p.waitForSelector('#auth-form');
  const known = await ask(p, 'pm@demo.test');
  ok('the answer is the same for unknown and known emails', unknown === known && /If an account exists/.test(known), known);
  const link = await resetLink(p);
  ok('a reset link is issued', /^#\/reset\/[A-Za-z0-9_-]{40,}$/.test(link || ''), link);

  await p.goto(h.URL + link); await p.waitForSelector('#reset-form');
  await p.fill('#rp-pass', 'brand-new-pass'); await p.fill('#rp-pass2', 'brand-new-pazz');
  await p.click('#reset-form button[type=submit]'); await p.waitForTimeout(200);
  ok('mismatched passwords are caught before sending', /match/i.test(await p.textContent('#reset-form')));
  await p.fill('#rp-pass2', 'brand-new-pass');
  await p.click('#reset-form button[type=submit]'); await p.waitForSelector('#auth-form');
  ok('success returns to sign-in with a message', /Password changed/i.test(await p.textContent('#toast-container')));
  ok('the token leaves the address bar', !(await p.evaluate(() => location.hash)).includes('reset'));

  await p.fill('#au-email', 'pm@demo.test'); await p.fill('#au-pass', 'brand-new-pass');
  await p.click('#auth-form button[type=submit]'); await p.waitForSelector('header button:has-text("Aruzhan Bekova")');
  ok('the new password works', true);
  await p.click('header button:has-text("Aruzhan Bekova")'); await p.click('text=Sign out'); await p.waitForSelector('#auth-form');
  await p.fill('#au-email', 'pm@demo.test'); await p.fill('#au-pass', 'demo1234');
  await p.click('#auth-form button[type=submit]'); await p.waitForTimeout(500);
  ok('the old password no longer works', await p.isVisible('#auth-form'));

  await p.goto(h.URL + link); await p.waitForSelector('#reset-form');
  await p.fill('#rp-pass', 'another-pass-1'); await p.fill('#rp-pass2', 'another-pass-1');
  await p.click('#reset-form button[type=submit]'); await p.waitForTimeout(500);
  ok('a used link is refused with a way forward', /invalid or has expired/i.test(await p.textContent('#reset-form')) && await p.isVisible('#reset-form >> text=Ask for a new link'));

  await b.close();
  console.log(results.join('\n'));
})().catch(e => { console.log(results.join('\n')); console.error('CRASH', e.message.split('\n')[0]); process.exit(1); });
