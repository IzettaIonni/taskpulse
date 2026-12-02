/**
 * js/config.js precedence (final review, Critical 1): on a deployed site (runtime config present) the URL must NOT be
 * able to redirect API calls — otherwise ?api=http&base=https://evil.tld leaks the session token.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'js', 'config.js'), 'utf8');
const results = [];
const ok = (n, c, extra = '') => results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${extra ? '  — ' + extra : ''}`);

function load(search, runtime) {
  const window = { location: { search }, TASKPULSE_RUNTIME: runtime };
  vm.runInNewContext(SRC, { window, URLSearchParams });
  return window.TASKPULSE_CONFIG;
}

const evil = '?api=http&base=https://evil.tld/api/v1';
let c = load(evil, { apiMode: 'http', apiBaseUrl: '/api/v1' });
ok('deployed: URL cannot change the API base', c.apiBaseUrl === '/api/v1', c.apiBaseUrl);
c = load('?api=mock', { apiMode: 'http', apiBaseUrl: '/api/v1' });
ok('deployed: URL cannot switch to mock', c.apiMode === 'http', c.apiMode);
c = load(evil, null);
ok('local dev (no runtime config): URL overrides still work', c.apiMode === 'http' && c.apiBaseUrl === 'https://evil.tld/api/v1');
c = load('', null);
ok('default is the mock', c.apiMode === 'mock');
console.log(results.join('\n'));
