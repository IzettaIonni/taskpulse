/**
 * TaskPulse — Constants, utilities, icons, toasts, error handling and form-validation feedback.
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
// =========================================================================
// CONSTANTS
// =========================================================================
const CFG = window.TASKPULSE_CONFIG;
const UI_PREFS_KEY = 'taskpulse.ui';

const COLUMNS = [
  { id: 'todo', label: 'To Do', accent: 'bg-slate-400' },
  { id: 'in_progress', label: 'In Progress', accent: 'bg-indigo-500' },
  { id: 'review', label: 'Review', accent: 'bg-amber-500' },
  { id: 'done', label: 'Done', accent: 'bg-emerald-500' }
];
const PRIORITIES = [
  { id: 'low', label: 'Low', cls: 'bg-slate-100 text-slate-600' },
  { id: 'medium', label: 'Medium', cls: 'bg-indigo-50 text-indigo-700' },
  { id: 'high', label: 'High', cls: 'bg-amber-100 text-amber-800' },
  { id: 'critical', label: 'Critical', cls: 'bg-red-100 text-red-700' }
];
const PROJECT_ROLES = [
  { id: 'PM', label: 'PM — Project Manager' },
  { id: 'DEV', label: 'DEV — Developer' },
  { id: 'UX', label: 'UX — UI/UX Designer' },
  { id: 'QA', label: 'QA — User Research & QA' },
  { id: 'OTHER', label: 'Other' }
];
// 700 shades: white initials stay readable (WCAG AA contrast ≥ 4.5:1).
const AVATAR_COLORS = ['bg-indigo-700', 'bg-emerald-700', 'bg-violet-700', 'bg-sky-700', 'bg-rose-700', 'bg-teal-700', 'bg-fuchsia-700', 'bg-amber-700'];

// =========================================================================
// THEME — System (default) / Light / Dark, remembered per browser
// =========================================================================
const THEME_KEY = 'taskpulse.theme';
const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
function themePref() {
  try { const t = localStorage.getItem(THEME_KEY); return t === 'light' || t === 'dark' ? t : 'system'; } catch (e) { return 'system'; }
}
function applyTheme() {
  const pref = themePref();
  const dark = pref === 'dark' || (pref === 'system' && !!(darkQuery && darkQuery.matches));
  document.documentElement.classList.toggle('dark', dark);
}
function setTheme(pref) {
  try {
    if (pref === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, pref);
  } catch (e) { /* private mode: applies to this page only */ }
  applyTheme();
  if (typeof render === 'function') render();
}
if (darkQuery) darkQuery.addEventListener('change', () => { if (themePref() === 'system') applyTheme(); });
applyTheme();

const columnLabel = (id) => (COLUMNS.find(c => c.id === id) || { label: id }).label;
const priorityOf = (id) => PRIORITIES.find(p => p.id === id) || PRIORITIES[1];

// =========================================================================
// UTILITIES
// =========================================================================
function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
// Safe JS literal for inline handlers: onclick="fn(${js(id)})"
function js(value) { return esc(JSON.stringify(value)); }

function getInitials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
function avatarColor(id) {
  let h = 0;
  for (const ch of String(id || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
function toDateStr(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function relDate(offsetDays) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return toDateStr(d);
}

function getDueStatus(dueDateStr, status) {
  if (!dueDateStr || status === 'done') return { type: 'normal', label: dueDateStr || 'No date' };
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const [y, m, d] = dueDateStr.split('-').map(Number);
  const diffDays = Math.round((new Date(y, m - 1, d).getTime() - todayStart.getTime()) / 86400000);
  if (diffDays < 0) return { type: 'overdue', days: -diffDays, label: `Overdue (${-diffDays}d)` };
  if (diffDays === 0) return { type: 'soon', days: 0, label: 'Due today' };
  if (diffDays === 1) return { type: 'soon', days: 1, label: 'Due tomorrow' };
  return { type: 'upcoming', days: diffDays, label: `Due ${dueDateStr}` };
}

function copyToClipboard(text, label) {
  const done = () => showToast(label || 'Copied to clipboard', 'success');
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).then(done, () => showToast('Copy failed. Code: ' + text, 'info'));
    return;
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    done();
  } catch (e) {
    showToast('Copy failed. Code: ' + text, 'info');
  }
}

// =========================================================================
// ICONS
// =========================================================================
const svg = (cls, body, sw = 2) => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const Icons = {
  logo: svg('w-6 h-6', '<path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/>', 2.2),
  kanban: svg('w-4 h-4', '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="M15 3v18"/>'),
  peer: svg('w-4 h-4', '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'),
  chart: svg('w-4 h-4', '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>'),
  shield: svg('w-4 h-4', '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>'),
  bell: svg('w-5 h-5', '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>'),
  plus: svg('w-4 h-4', '<path d="M12 5v14"/><path d="M5 12h14"/>', 2.2),
  search: svg('w-4 h-4', '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>'),
  calendar: svg('w-3.5 h-3.5', '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>'),
  copy: svg('w-3.5 h-3.5', '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
  logout: svg('w-4 h-4', '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>'),
  refresh: svg('w-4 h-4', '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>'),
  edit: svg('w-3.5 h-3.5', '<path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>'),
  trash: svg('w-3.5 h-3.5', '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>'),
  arrowLeft: svg('w-3.5 h-3.5', '<path d="m15 18-6-6 6-6"/>', 2.2),
  arrowRight: svg('w-3.5 h-3.5', '<path d="m9 18 6-6-6-6"/>', 2.2),
  info: svg('w-3.5 h-3.5', '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>'),
  alert: svg('w-4 h-4', '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>'),
  alertSmall: svg('w-3.5 h-3.5', '<circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>', 2.2),
  check: svg('w-4 h-4', '<polyline points="20 6 9 17 4 12"/>', 2.2),
  close: svg('w-5 h-5', '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'),
  users: svg('w-4 h-4', '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'),
  user: svg('w-4 h-4', '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'),
  lock: svg('w-4 h-4', '<rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>'),
  star: (filled) => `<svg class="w-5 h-5 ${filled ? 'text-amber-400' : 'text-slate-300'}" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`
};

// =========================================================================
// TOASTS, BUSY BAR, ERRORS
// =========================================================================
/** opts.actionLabel + opts.onAction add a button (e.g. Undo) and keep the toast up longer. */
function showToast(message, type = 'info', opts = {}) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const colors = {
    success: 'bg-emerald-700 text-white border-emerald-800',
    error: 'bg-red-600 text-white border-red-700',
    warning: 'bg-amber-700 text-white border-amber-800',
    info: 'bg-navy-900 text-white border-slate-700'
  };
  const el = document.createElement('div');
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const isProblem = type === 'error' || type === 'warning';
  el.className = `pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium animate-fade-in ${isProblem ? 'shake' : ''} ${colors[type] || colors.info}`;
  el.innerHTML = isProblem
    ? `<span class="mt-0.5 shrink-0">${Icons.alert}</span><span class="flex-1"><span class="block font-bold">${type === 'error' ? 'Action failed' : 'Heads up'}</span>${esc(message)}</span>`
    : `<span class="flex-1">${esc(message)}</span>`;
  if (opts.actionLabel && typeof opts.onAction === 'function') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'shrink-0 -my-1 px-2.5 py-1 rounded-lg text-xs font-bold underline underline-offset-2 hover:bg-white/15';
    btn.textContent = opts.actionLabel;
    btn.addEventListener('click', (e) => { e.stopPropagation(); el.remove(); opts.onAction(); });
    el.appendChild(btn);
  }
  el.title = 'Click to dismiss';
  el.addEventListener('click', () => el.remove()); // on phones the toast sits over the header: let people clear it
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, opts.actionLabel ? 6500 : (type === 'error' ? 5000 : 3200));
}

function updateBusyBar() {
  const bar = document.getElementById('busy-bar');
  if (bar) bar.classList.toggle('hidden', ui.pending <= 0);
}

/** Tracks a request for the global busy indicator. */
async function track(promise) {
  ui.pending++;
  updateBusyBar();
  try { return await promise; } finally { ui.pending--; updateBusyBar(); }
}

/** Disables a submit button while an action runs. */
async function withButton(btn, fn) {
  const original = btn ? btn.innerHTML : '';
  if (btn) { btn.disabled = true; btn.classList.add('opacity-60', 'cursor-wait'); btn.textContent = 'Please wait…'; }
  try { return await fn(); } finally {
    if (btn && btn.isConnected) { btn.disabled = false; btn.classList.remove('opacity-60', 'cursor-wait'); btn.innerHTML = original; }
  }
}

/**
 * Shows an API error: inside a form (highlighted fields + error box) or as a toast.
 * Session expiry always returns the user to the sign-in screen.
 */
function handleError(e, { form } = {}) {
  // Expected business errors (4xx) are shown to the user; only unexpected ones go to the console.
  if (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) console.error(e);
  if (e && e.code === 'UNAUTHORIZED') {
    clearSession();
    showToast(e.message, 'warning');
    render();
    return;
  }
  const message = (e && e.message) || 'Something went wrong. Please try again.';
  // e.g. wrong email/password: both fields are one problem, so fixing either clears both.
  const linked = !!(e && ERROR_CODE_FIELDS[e.code] && Object.keys(ERROR_CODE_FIELDS[e.code]).length > 1);
  if (form && form.isConnected) showFormErrors(form, message, apiErrorToFields(e), { linked });
  else showToast(message, 'error');
}

// =========================================================================
// FORM VALIDATION FEEDBACK
// Invalid fields get a red outline + an inline message under them; the form's
// error box summarises the problem. Editing a field clears its error.
// =========================================================================

// Error codes without per-field details → which fields to highlight ('' = highlight, no inline text).
const ERROR_CODE_FIELDS = {
  INVALID_CREDENTIALS: { email: '', password: '' },
  EMAIL_TAKEN: { email: 'This email is already registered. Sign in instead.' },
  INVITE_NOT_FOUND: { inviteCode: 'No workspace uses this code. Check it with your team.' },
  WORKSPACE_FULL: { inviteCode: 'This team already has 6 members.' }
};
// API detail keys that map to a differently named form control.
const DETAIL_FIELD_ALIASES = { raci: 'raciR' };

function apiErrorToFields(e) {
  if (!e) return {};
  if (ERROR_CODE_FIELDS[e.code]) return { ...ERROR_CODE_FIELDS[e.code] };
  const fields = {};
  Object.entries(e.details || {}).forEach(([key, msg]) => {
    if (key === '_') return;
    fields[DETAIL_FIELD_ALIASES[key] || key] = msg;
  });
  return fields;
}

function formControl(form, name) {
  const el = form.elements.namedItem(name);
  if (!el) return null;
  return el instanceof RadioNodeList ? el[0] : el;
}

function errorBox() {
  return '<div data-form-error role="alert" class="hidden form-error-box"></div>';
}

function clearFieldError(input) {
  if (!input || !input.classList || !input.classList.contains('field-invalid')) return;
  input.classList.remove('field-invalid');
  input.removeAttribute('aria-invalid');
  input.removeAttribute('data-error-linked');
  const msg = input.nextElementSibling;
  if (msg && msg.classList.contains('field-error')) msg.remove();
  input.removeAttribute('aria-describedby');
}

function clearFormErrors(form) {
  form.querySelectorAll('.field-invalid').forEach(clearFieldError);
  const box = form.querySelector('[data-form-error]');
  if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
}

/** Clears a field's error as soon as the user edits it; hides the box when nothing is left. */
function bindLiveValidation(form) {
  const onEdit = (e) => {
    if (!e.target.classList || !e.target.classList.contains('field-invalid')) return;
    if (e.target.hasAttribute('data-error-linked')) form.querySelectorAll('[data-error-linked]').forEach(clearFieldError);
    else clearFieldError(e.target);
    if (!form.querySelector('.field-invalid')) {
      const box = form.querySelector('[data-form-error]');
      if (box) box.classList.add('hidden');
    }
  };
  form.addEventListener('input', onEdit);
  form.addEventListener('change', onEdit);
}

/**
 * @param {HTMLFormElement} form
 * @param {string} message  summary shown in the error box
 * @param {Object<string,string>} fields  control name → inline message ('' = highlight only)
 * @param {{linked?: boolean}} options  linked: editing any highlighted field clears all of them
 */
function showFormErrors(form, message, fields = {}, { linked = false } = {}) {
  clearFormErrors(form);
  let firstInvalid = null;
  Object.entries(fields).forEach(([name, text]) => {
    const input = formControl(form, name);
    if (!input) return;
    input.classList.add('field-invalid');
    input.setAttribute('aria-invalid', 'true');
    if (linked) input.setAttribute('data-error-linked', '');
    if (text) {
      const p = document.createElement('p');
      p.className = 'field-error';
      p.id = `${input.id || name}-error`;
      p.innerHTML = `${Icons.alertSmall}<span>${esc(text)}</span>`;
      input.insertAdjacentElement('afterend', p);
      input.setAttribute('aria-describedby', p.id);
    }
    if (!firstInvalid) firstInvalid = input;
  });

  const box = form.querySelector('[data-form-error]');
  if (box) {
    box.innerHTML = `${Icons.alert}<span>${esc(message)}</span>`;
    box.classList.remove('hidden', 'shake');
    void box.offsetWidth; // restart the shake animation on repeated errors
    box.classList.add('shake');
  }
  if (firstInvalid) firstInvalid.focus();
  else if (box) box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

/** Runs client-side rules; shows errors and returns false if any rule fails. */
function validateForm(form, rules) {
  const fields = {};
  rules.forEach(([name, isValid, message]) => {
    if (fields[name] === undefined && !isValid) fields[name] = message;
  });
  const count = Object.keys(fields).length;
  if (count === 0) { clearFormErrors(form); return true; }
  showFormErrors(form, count === 1 ? Object.values(fields)[0] : `Please fix the ${count} highlighted fields.`, fields);
  return false;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const lenBetween = (v, min, max) => v.trim().length >= min && v.trim().length <= max;
