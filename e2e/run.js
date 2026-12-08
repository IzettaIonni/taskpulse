#!/usr/bin/env node
/**
 * Browser e2e runner.   TARGET=mock node e2e/run.js   |   TARGET=http node e2e/run.js
 * http mode: creates a fresh e2e database, runs migrations, starts uvicorn on E2E_API_PORT, seeds before each suite.
 */
const fs = require('fs');
const http = require('http');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const h = require('./harness');

const SUITES = ['config.spec.js', 'core.spec.js', 'validation.spec.js', 'should.spec.js', 'a11y.spec.js', 'render.spec.js', 'live.spec.js', 'onboarding.spec.js', 'mobile.spec.js', 'taskview.spec.js', 'routing.spec.js', 'cards.spec.js', 'wip.spec.js', 'reset.spec.js', 'theme.spec.js'];
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

function buildCss() {
  if (fs.existsSync(h.CSS_FILE)) return;
  fs.mkdirSync(path.dirname(h.CSS_FILE), { recursive: true });
  const cfg = path.join(path.dirname(h.CSS_FILE), 'tailwind.config.js');
  const input = path.join(path.dirname(h.CSS_FILE), 'in.css');
  fs.writeFileSync(cfg, `module.exports={content:[${JSON.stringify(path.join(h.ROOT, 'index.html'))},${JSON.stringify(path.join(h.ROOT, 'js/**/*.js'))}],` +
    `theme:{extend:{fontFamily:{sans:['Inter','system-ui','sans-serif']},colors:{navy:{900:'#0F172A',800:'#1E293B',700:'#334155'}}}}};`);
  fs.writeFileSync(input, '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n');
  execFileSync('npx', ['-y', 'tailwindcss@3.4.17', '-c', cfg, '-i', input, '-o', h.CSS_FILE], { stdio: 'ignore' });
}

function startStatic() {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.resolve(h.ROOT, rel);
    if (!file.startsWith(h.ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve => server.listen(h.STATIC_PORT, '127.0.0.1', () => resolve(server)));
}

function prepareDatabase() {
  const backend = path.join(h.ROOT, 'backend');
  const script = `import os
from sqlalchemy import create_engine, make_url, text
u = make_url(os.environ["DATABASE_URL"])
e = create_engine(u.set(database="postgres"), isolation_level="AUTOCOMMIT")
with e.connect() as c:
    c.execute(text(f'DROP DATABASE IF EXISTS "{u.database}" WITH (FORCE)'))
    c.execute(text(f'CREATE DATABASE "{u.database}"'))`;
  execFileSync('python3', ['-c', script], { cwd: backend, env: h.backendEnv(), stdio: 'inherit' });
  execFileSync('python3', ['-m', 'alembic', 'upgrade', 'head'], { cwd: backend, env: h.backendEnv(), stdio: 'ignore' });
}

async function startBackend() {
  prepareDatabase();
  const proc = spawn('python3', ['-m', 'uvicorn', 'app.main:app', '--host', '127.0.0.1', '--port', String(h.API_PORT)],
    { cwd: path.join(h.ROOT, 'backend'), env: h.backendEnv(), stdio: ['ignore', 'ignore', 'pipe'] });
  let log = '';
  proc.stderr.on('data', d => { log += d; });
  for (let i = 0; i < 60; i++) {
    const ok = await new Promise(r => http.get(`${h.API_BASE}/openapi.json`, res => { res.resume(); r(res.statusCode === 200); }).on('error', () => r(false)));
    if (ok) return proc;
    await new Promise(r => setTimeout(r, 250));
  }
  proc.kill();
  throw new Error('Backend did not start:\n' + log.slice(-2000));
}

(async () => {
  fs.mkdirSync(path.join(__dirname, 'shots'), { recursive: true });
  const server = await startStatic();
  const backend = h.TARGET === 'http' ? await startBackend() : null;
  let failed = 0, passed = 0;
  try {
    // ONLY=theme.spec.js,core.spec.js runs a subset while iterating; the gate always runs everything.
    const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
    for (const suite of SUITES.filter(s => !only || only.includes(s))) {
      // Async on purpose: the static server lives in this process and must keep serving while a suite runs.
      const r = await new Promise(resolve => {
        const child = spawn('node', [path.join(__dirname, suite)], { env: process.env });
        let buf = '';
        child.stdout.on('data', d => { buf += d; });
        child.stderr.on('data', d => { buf += d; });
        child.on('close', status => resolve({ status, out: buf }));
      });
      const out = r.out;
      const p = (out.match(/^PASS/mg) || []).length, f = (out.match(/^(FAIL|CRASH)/mg) || []).length + (r.status ? 1 : 0);
      passed += p; failed += f;
      console.log(`\n=== ${suite} [${h.TARGET}] — ${p} passed${f ? `, ${f} failed` : ''}`);
      out.split('\n').filter(l => /^(FAIL|CRASH)/.test(l)).forEach(l => console.log('  ' + l));
    }
  } finally {
    server.close();
    if (backend) backend.kill();
  }
  console.log(`\nTOTAL [${h.TARGET}]: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(1); });
