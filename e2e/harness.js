/**
 * Shared harness for the browser e2e suites.
 *   TARGET=mock (default) — frontend with the in-browser mock backend
 *   TARGET=http           — frontend against the FastAPI backend (started by run.js on a separate e2e database)
 * Needs: global Playwright with Chromium; Python deps from backend/requirements-dev.txt; PostgreSQL for TARGET=http.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TARGET = process.env.TARGET || 'mock';
const STATIC_PORT = Number(process.env.E2E_STATIC_PORT || 8000);
const API_PORT = Number(process.env.E2E_API_PORT || 8001);
const API_BASE = `http://127.0.0.1:${API_PORT}/api/v1`;
const PAGE = `http://127.0.0.1:${STATIC_PORT}/index.html`;
const URL = TARGET === 'http' ? `${PAGE}?api=http&base=${encodeURIComponent(API_BASE)}` : PAGE;
const E2E_DB = process.env.E2E_DATABASE_URL || 'postgresql+psycopg://postgres@localhost:5433/taskpulse_e2e';

const CSS_FILE = path.join(__dirname, '.cache', 'tailwind.css');
const CSS = fs.existsSync(CSS_FILE) ? fs.readFileSync(CSS_FILE, 'utf8') : '';

// Tailwind's CDN is replaced by a locally built stylesheet so the suites also run offline.
async function routeAssets(ctx) {
  await ctx.route('https://cdn.tailwindcss.com/**', r => r.fulfill({
    contentType: 'application/javascript',
    body: `window.tailwind={};document.addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent=${JSON.stringify(CSS)};document.head.prepend(s);});`
  }));
  await ctx.route('https://fonts.googleapis.com/**', r => r.fulfill({ contentType: 'text/css', body: '' }));
}

function backendEnv() {
  return { ...process.env, DATABASE_URL: E2E_DB, APP_ENV: 'e2e', REMINDERS_ENABLED: 'false',
    CORS_ORIGINS: JSON.stringify([`http://127.0.0.1:${STATIC_PORT}`]) };
}

/** Fresh demo data before each suite (mock: a new browser context already starts from the seed). */
function reset() {
  if (TARGET !== 'http') return;
  execFileSync('python3', ['-m', 'app.seed', '--reset'], { cwd: path.join(ROOT, 'backend'), env: backendEnv(), stdio: 'ignore' });
}

const DEMO_EMAILS = {
  'Demo PM': 'pm@demo.test', 'Demo Developer': 'dev@demo.test', 'Demo Designer': 'ux@demo.test',
  'Demo QA': 'qa@demo.test', 'Demo Instructor': 'instructor@demo.test'
};

/** Signs in as a demo account: one-click buttons exist only with the mock; with the real API use the form. */
async function demoLogin(page, label) {
  if (TARGET === 'mock') { await page.click(`text=${label}`); return; }
  await page.fill('#au-email', DEMO_EMAILS[label]);
  await page.fill('#au-pass', 'demo1234');
  await page.click('#auth-form button[type=submit]');
}

module.exports = { ROOT, TARGET, STATIC_PORT, API_PORT, API_BASE, PAGE, URL, E2E_DB, CSS, CSS_FILE, routeAssets, reset, demoLogin, backendEnv };
