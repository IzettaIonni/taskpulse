/**
 * TaskPulse — frontend (vanilla JS, no build step).
 * Talks to the backend ONLY through window.api (see js/api/ and docs/API_CONTRACT.md).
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
const AVATAR_COLORS = ['bg-indigo-600', 'bg-emerald-600', 'bg-violet-600', 'bg-sky-600', 'bg-rose-600', 'bg-teal-600', 'bg-fuchsia-600', 'bg-amber-600'];

const columnLabel = (id) => (COLUMNS.find(c => c.id === id) || { label: id }).label;
const priorityOf = (id) => PRIORITIES.find(p => p.id === id) || PRIORITIES[1];

// =========================================================================
// STATE
// =========================================================================
let store = {
  booting: true,
  user: null,            // User
  workspaces: [],        // Workspace[]
  wsId: null,
  workspace: null,       // Workspace (active)
  members: [],           // Member[] (incl. observers)
  tasks: [],             // Task[]
  myReviews: [],         // PeerReview[] for the viewed sprint
  reviewSummary: null,   // PeerReviewSummary for the viewed sprint
  loadingWs: false,
  wsError: null,
  teams: null            // instructor "All teams" overview: { loading, rows, error }
};

let ui = loadUiPrefs();
let filters = emptyFilters();

function emptyFilters() { return { search: '', memberId: 'all', raciRole: 'all', overdueOnly: false }; }

function loadUiPrefs() {
  // reviewSprint: sprint shown in Peer Review / Instructor View; null = current sprint.
  const base = { tab: 'board', wsId: null, authMode: 'login', notifOpen: false, menuOpen: false, draggedTaskId: null, peerDrafts: {}, pending: 0, reviewSprint: null };
  try {
    const saved = JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}');
    if (saved.tab) base.tab = saved.tab;
    if (saved.wsId) base.wsId = saved.wsId;
  } catch (e) { /* ignore */ }
  return base;
}
function saveUiPrefs() {
  try { localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ tab: ui.tab, wsId: store.wsId })); } catch (e) { /* ignore */ }
}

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
function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const colors = {
    success: 'bg-emerald-600 text-white border-emerald-700',
    error: 'bg-red-600 text-white border-red-700',
    warning: 'bg-amber-500 text-white border-amber-600',
    info: 'bg-navy-900 text-white border-slate-700'
  };
  const el = document.createElement('div');
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const isProblem = type === 'error' || type === 'warning';
  el.className = `pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium animate-fade-in ${isProblem ? 'shake' : ''} ${colors[type] || colors.info}`;
  el.innerHTML = isProblem
    ? `<span class="mt-0.5 shrink-0">${Icons.alert}</span><span class="flex-1"><span class="block font-bold">${type === 'error' ? 'Action failed' : 'Heads up'}</span>${esc(message)}</span>`
    : `<span class="flex-1">${esc(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, type === 'error' ? 5000 : 3200);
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

// =========================================================================
// DERIVED DATA
// =========================================================================
function isReadOnly() {
  return !!(store.workspace && store.workspace.myMembership.memberRole === 'observer');
}
function seatMembers() { return store.members.filter(m => m.memberRole !== 'observer'); }
function memberById(id) { return store.members.find(m => m.userId === id) || null; }
function memberName(id) { const m = memberById(id); return m ? m.fullName : 'Unknown'; }
function roleLabel(m) { return m.memberRole === 'observer' ? 'Instructor' : (m.projectRole || 'Member'); }

/**
 * Deadline alerts (Should: Automated Reminders): open tasks that are overdue or due within 24h.
 * `mine` = the current user is Responsible — reminders target the R person (Idea List #5).
 */
function getAlerts() {
  return store.tasks
    .filter(t => t.status !== 'done')
    .map(t => ({ task: t, ds: getDueStatus(t.dueDate, t.status), mine: !!store.user && t.raci.responsibleId === store.user.id }))
    .filter(x => x.ds.type === 'overdue' || x.ds.type === 'soon')
    .sort((a, b) => (a.ds.type === 'overdue' ? -1 : 0) - (b.ds.type === 'overdue' ? -1 : 0) || a.task.dueDate.localeCompare(b.task.dueDate));
}

/** Sprint currently shown in review-related views. */
function viewedSprint() {
  return ui.reviewSprint || (store.workspace && store.workspace.currentSprint) || '';
}
function isViewingClosedSprint() {
  return !!(store.workspace && ui.reviewSprint && ui.reviewSprint !== store.workspace.currentSprint);
}

/** Per-member progress metrics for the active workspace. */
function computeMemberStats() {
  return memberStatsFor(seatMembers(), store.tasks, store.reviewSummary);
}

/** Per-member progress metrics (no ICS) for any team. ICS fields are added only when features.ics is on. */
function memberStatsFor(members, tasks, reviewSummary) {
  const summary = (reviewSummary && reviewSummary.members) || [];
  const stats = members.map(m => {
    const raci = { R: 0, A: 0, C: 0, I: 0 };
    let doneAsR = 0, openAsR = 0, overdueAsR = 0;
    tasks.forEach(t => {
      if (t.raci.responsibleId === m.userId) {
        raci.R++;
        if (t.status === 'done') doneAsR++;
        else {
          openAsR++;
          if (getDueStatus(t.dueDate, t.status).type === 'overdue') overdueAsR++;
        }
      }
      if (t.raci.accountableId === m.userId) raci.A++;
      if (t.raci.consultedIds.includes(m.userId)) raci.C++;
      if (t.raci.informedIds.includes(m.userId)) raci.I++;
    });
    const peer = summary.find(s => s.userId === m.userId) || { reviewCount: 0, givenCount: 0, average: null };
    return {
      member: m, raci, doneAsR, openAsR, overdueAsR,
      peerAvg: peer.average, reviewCount: peer.reviewCount,
      givenCount: peer.givenCount || 0, expectedGiven: Math.max(members.length - 1, 0)
    };
  });
  if (CFG.features.ics) addIcs(stats, tasks);
  return stats;
}

/**
 * Team health for the instructor overview ("spot failing teams before deadlines", Idea List #3).
 * Needs attention: any overdue task. Watch: someone has no completed task, or peer reviews are missing.
 */
function computeTeamHealth(ws, members, tasks, reviewSummary) {
  const seats = members.filter(m => m.memberRole !== 'observer');
  const stats = memberStatsFor(seats, tasks, reviewSummary);
  const total = tasks.length;
  const done = tasks.filter(t => t.status === 'done').length;
  const overdue = tasks.filter(t => getDueStatus(t.dueDate, t.status).type === 'overdue').length;
  const dueSoon = tasks.filter(t => getDueStatus(t.dueDate, t.status).type === 'soon').length;
  const idle = stats.filter(s => s.doneAsR === 0).map(s => s.member.fullName);
  const reviewsGiven = stats.reduce((a, s) => a + s.givenCount, 0);
  const reviewsExpected = seats.length * Math.max(seats.length - 1, 0);

  const reasons = [];
  if (overdue) reasons.push(`${overdue} overdue task${overdue > 1 ? 's' : ''}`);
  if (idle.length) reasons.push(`${idle.length} without completed tasks`);
  if (reviewsExpected && reviewsGiven < reviewsExpected) reasons.push(`peer reviews ${reviewsGiven}/${reviewsExpected}`);
  const status = overdue ? 'attention' : (reasons.length ? 'watch' : 'ok');

  return {
    ws, seats: seats.length, total, done, overdue, dueSoon, idle, reviewsGiven, reviewsExpected,
    pct: total ? Math.round((done / total) * 100) : 0, status, reasons
  };
}

/**
 * EXTENSION POINT (Out of Scope per Charter): Individual Contribution Score.
 * ICS = 60% task score (done tasks: R = 1.0, A = 0.5, relative to the top member) + 40% peer average (1–5 → 0–100).
 */
function addIcs(stats, tasks) {
  const points = {};
  stats.forEach(s => { points[s.member.userId] = 0; });
  tasks.filter(t => t.status === 'done').forEach(t => {
    if (points[t.raci.responsibleId] !== undefined) points[t.raci.responsibleId] += 1;
    if (points[t.raci.accountableId] !== undefined) points[t.raci.accountableId] += 0.5;
  });
  const max = Math.max(0, ...Object.values(points));
  stats.forEach(s => {
    const taskScore = max > 0 ? Math.round((points[s.member.userId] / max) * 100) : 0;
    const peerScore = s.peerAvg ? Math.round((s.peerAvg / 5) * 100) : 0;
    s.ics = { points: points[s.member.userId], taskScore, peerScore, value: Math.round(0.6 * taskScore + 0.4 * peerScore) };
  });
}

// =========================================================================
// DATA LOADING
// =========================================================================
function clearSession() {
  store.user = null;
  store.workspaces = [];
  store.wsId = null;
  store.workspace = null;
  store.members = [];
  store.tasks = [];
  store.myReviews = [];
  store.reviewSummary = null;
  store.teams = null;
  ui.peerDrafts = {};
  ui.reviewSprint = null;
}

async function boot() {
  render();
  if (!api.hasSession()) {
    store.booting = false;
    render();
    return;
  }
  try {
    store.user = await track(api.getMe());
    await loadWorkspaces(ui.wsId);
  } catch (e) {
    handleError(e);
  } finally {
    store.booting = false;
    render();
  }
}

async function loadWorkspaces(preferId) {
  store.workspaces = await track(api.listWorkspaces());
  const ids = store.workspaces.map(w => w.id);
  const target = ids.includes(preferId) ? preferId : (ids.includes(store.wsId) ? store.wsId : ids[0]);
  if (target) await loadWorkspace(target);
  else {
    store.wsId = null;
    store.workspace = null;
    store.members = [];
    store.tasks = [];
    store.myReviews = [];
    store.reviewSummary = null;
    render();
  }
}

async function loadWorkspace(wsId) {
  if (wsId !== store.wsId) ui.reviewSprint = null; // a new team starts on its current sprint
  store.wsId = wsId;
  store.loadingWs = true;
  store.wsError = null;
  render();
  try {
    const sprint = ui.reviewSprint || undefined;
    const [workspace, members, tasks, myReviews, reviewSummary] = await track(Promise.all([
      api.getWorkspace(wsId),
      api.listMembers(wsId),
      api.listTasks(wsId),
      api.listMyPeerReviews(wsId, sprint),
      api.getPeerReviewSummary(wsId, sprint)
    ]));
    Object.assign(store, { workspace, members, tasks, myReviews, reviewSummary });
    const idx = store.workspaces.findIndex(w => w.id === wsId);
    if (idx !== -1) store.workspaces[idx] = workspace;
    if (ui.tab === 'analytics' && !CFG.features.ics) ui.tab = 'board';
    if (ui.tab === 'teams' && store.user.accountRole !== 'instructor') ui.tab = 'board';
    saveUiPrefs();
  } catch (e) {
    store.wsError = e;
    handleError(e);
  } finally {
    store.loadingWs = false;
    render();
  }
  if (ui.tab === 'teams' && !store.teams) loadTeamsOverview();
  checkDesktopReminders();
}

/** Reloads reviews for the viewed sprint (ui.reviewSprint, or current when null). */
async function refreshReviews() {
  const sprint = ui.reviewSprint || undefined;
  const [myReviews, reviewSummary] = await track(Promise.all([
    api.listMyPeerReviews(store.wsId, sprint),
    api.getPeerReviewSummary(store.wsId, sprint)
  ]));
  store.myReviews = myReviews;
  store.reviewSummary = reviewSummary;
}

async function selectReviewSprint(sprint) {
  ui.reviewSprint = sprint === store.workspace.currentSprint ? null : sprint;
  try { await refreshReviews(); } catch (e) { handleError(e); }
  render();
}

function selectTab(tab) {
  ui.tab = tab;
  saveUiPrefs();
  render();
  if (tab === 'teams' && !store.teams) loadTeamsOverview();
}

let teamsLoadSeq = 0;

/**
 * Instructor overview: health of every team the instructor observes. Uses existing endpoints only.
 * Always re-reads the workspace list from the API (the cached list may be stale right after a join),
 * and only the most recent call is allowed to write its result.
 */
async function loadTeamsOverview() {
  const seq = ++teamsLoadSeq;
  store.teams = { loading: true, rows: (store.teams && store.teams.rows) || [], error: null };
  render();
  try {
    const workspaces = await track(api.listWorkspaces());
    const observed = workspaces.filter(w => w.myMembership.memberRole === 'observer');
    const rows = await track(Promise.all(observed.map(async ws => {
      const [members, tasks, summary] = await Promise.all([api.listMembers(ws.id), api.listTasks(ws.id), api.getPeerReviewSummary(ws.id)]);
      return computeTeamHealth(ws, members, tasks, summary);
    })));
    if (seq !== teamsLoadSeq) return; // superseded by a newer load
    const rank = { attention: 0, watch: 1, ok: 2 };
    rows.sort((a, b) => rank[a.status] - rank[b.status] || b.overdue - a.overdue || a.pct - b.pct);
    store.teams = { loading: false, rows, error: null, loadedAt: new Date() };
  } catch (e) {
    if (seq !== teamsLoadSeq) return;
    store.teams = { loading: false, rows: [], error: e };
    handleError(e);
  }
  render();
}

function openTeam(wsId) {
  ui.tab = 'instructor';
  saveUiPrefs();
  setActiveWorkspace(wsId);
}

// =========================================================================
// DESKTOP REMINDERS (Should: Automated Reminders, frontend part)
// While TaskPulse is open, the browser shows a system notification once per task per day
// for tasks where the user is Responsible and that are overdue or due within 24h.
// Email reminders are the backend's job (contract §3, item 10).
// =========================================================================
const REMINDER_LOG_KEY = 'taskpulse.reminded';
const REMINDER_INTERVAL_MS = 15 * 60 * 1000;

function desktopReminderState() {
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission; // 'default' | 'granted' | 'denied'
}

async function enableDesktopReminders() {
  if (desktopReminderState() === 'unsupported') { showToast('This browser does not support notifications.', 'warning'); return; }
  let permission = Notification.permission;
  try { permission = await Notification.requestPermission(); } catch (e) { /* old Safari: callback API */ }
  render();
  if (permission === 'granted') {
    showToast('Desktop reminders are on for tasks where you are Responsible.', 'success');
    checkDesktopReminders();
  } else {
    showToast('Notifications are blocked. Allow them for this site in your browser settings.', 'warning');
  }
}

function checkDesktopReminders() {
  if (desktopReminderState() !== 'granted' || !store.workspace || isReadOnly()) return;
  const today = toDateStr(new Date());
  let log = {};
  try { log = JSON.parse(localStorage.getItem(REMINDER_LOG_KEY) || '{}'); } catch (e) { log = {}; }
  Object.keys(log).forEach(k => { if (!k.includes(`:${today}:`)) delete log[k]; }); // keep only today's entries
  getAlerts().filter(a => a.mine).forEach(a => {
    const key = `${a.task.id}:${today}:${a.ds.type}`;
    if (log[key]) return;
    try {
      const n = new Notification(`TaskPulse · ${a.ds.label}`, { body: `${a.task.title}\n${store.workspace.name}`, tag: `taskpulse-${a.task.id}` });
      const taskId = a.task.id;
      n.onclick = () => { window.focus(); openTaskModal(taskId); n.close(); };
      log[key] = 1;
    } catch (e) { /* notifications can fail in some contexts; the in-app bell still works */ }
  });
  try { localStorage.setItem(REMINDER_LOG_KEY, JSON.stringify(log)); } catch (e) { /* ignore */ }
}
setInterval(checkDesktopReminders, REMINDER_INTERVAL_MS);

function replaceTask(task) {
  const idx = store.tasks.findIndex(t => t.id === task.id);
  if (idx === -1) store.tasks.push(task); else store.tasks[idx] = task;
  checkDesktopReminders(); // a new due date or assignee may need a reminder
}

// =========================================================================
// AUTH ACTIONS
// =========================================================================
async function handleAuthSubmit(e) {
  e.preventDefault();
  const f = e.target;
  const isLogin = ui.authMode === 'login';
  const val = (name) => (formControl(f, name) ? formControl(f, name).value : '');
  const email = val('email').trim();
  const password = val('password');

  const rules = [];
  if (!isLogin) rules.push(['fullName', lenBetween(val('fullName'), 2, 80), 'Enter your full name (2–80 characters).']);
  rules.push(['email', email.length > 0, 'Enter your email.']);
  rules.push(['email', EMAIL_RE.test(email), 'This doesn’t look like an email address (name@university.kz).']);
  rules.push(['password', password.length > 0, 'Enter your password.']);
  if (!isLogin) rules.push(['password', password.length >= 8, `Password is too short: ${password.length}/8 characters.`]);
  if (!validateForm(f, rules)) return;

  await withButton(f.querySelector('button[type="submit"]'), async () => {
    try {
      const session = isLogin
        ? await track(api.login({ email, password }))
        : await track(api.register({ fullName: val('fullName').trim(), email, password, accountRole: val('accountRole') }));
      store.user = session.user;
      ui.tab = session.user.accountRole === 'instructor' ? 'teams' : 'board';
      showToast(`Welcome, ${session.user.fullName}!`, 'success');
      await loadWorkspaces(ui.wsId);
    } catch (err) {
      handleError(err, { form: f });
      if (err && err.code === 'INVALID_CREDENTIALS') {
        // Common practice: keep the email, clear the password and put the cursor there.
        const pass = formControl(f, 'password');
        pass.value = '';
        pass.focus();
      }
    }
  });
  if (store.user) render(); // on failure keep the form and its error message on screen
}

async function demoLogin(email) {
  try {
    const session = await track(api.login({ email, password: api.demoPassword }));
    store.user = session.user;
    ui.tab = session.user.accountRole === 'instructor' ? 'teams' : 'board';
    await loadWorkspaces(ui.wsId);
    showToast(`Signed in as ${session.user.fullName}`, 'info');
  } catch (e) {
    handleError(e);
  }
  render();
}

async function signOut() {
  ui.menuOpen = false;
  try { await track(api.logout()); } catch (e) { /* token is cleared anyway */ }
  clearSession();
  filters = emptyFilters();
  showToast('Signed out', 'info');
  render();
}

/** Browser-notification switch shown in the profile (state comes from the browser, not the API). */
function desktopReminderControl() {
  const state = desktopReminderState();
  const line = (text, cls = 'text-slate-600') => `<p class="text-xs ${cls}">${text}</p>`;
  if (state === 'unsupported') return line('Desktop notifications are not supported in this browser.', 'text-slate-500');
  if (state === 'granted') return line(`${Icons.check.replace('w-4 h-4', 'w-3.5 h-3.5 inline -mt-0.5 text-emerald-600')} <span class="font-semibold">Desktop reminders are on</span> while TaskPulse is open.`);
  if (state === 'denied') return line('Desktop notifications are blocked. Allow them for this site in your browser settings.', 'text-amber-700 font-medium');
  return `
    <div class="flex flex-wrap items-center justify-between gap-2">
      ${line('Also show a desktop notification while TaskPulse is open.')}
      <button type="button" onclick="enableDesktopReminders().then(() => { const c = document.getElementById('desktop-reminder-control'); if (c) c.innerHTML = desktopReminderControl(); })" class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-white border border-indigo-200 rounded-lg hover:bg-indigo-50">${Icons.bell.replace('w-5 h-5', 'w-3.5 h-3.5')} Enable</button>
    </div>`;
}

function openProfileModal() {
  ui.menuOpen = false;
  const u = store.user;
  const ws = store.workspace;
  const canEditRole = ws && !isReadOnly();
  openModal(`
    <div class="p-6">
      ${modalHeader('My Profile', esc(u.email))}
      <form id="profile-form" class="space-y-4">
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1" for="pf-name">Full name *</label>
          <input id="pf-name" name="fullName" required minlength="2" maxlength="80" value="${esc(u.fullName)}" class="${inputCls}" />
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div class="block text-xs font-semibold text-slate-700 mb-1">Account type</div>
            <div class="px-3.5 py-2.5 text-sm rounded-xl bg-slate-50 border border-slate-200 capitalize">${esc(u.accountRole)}</div>
          </div>
          ${canEditRole ? `
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1" for="pf-role">My role in “${esc(ws.name)}”</label>
              <select id="pf-role" name="projectRole" class="${selectCls}">
                ${PROJECT_ROLES.map(r => `<option value="${r.id}" ${r.id === ws.myMembership.projectRole ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}
              </select>
            </div>` : ''}
        </div>
        ${u.accountRole === 'student' ? `
          <fieldset class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <legend class="text-xs font-bold uppercase tracking-wider text-slate-700 px-1">Deadline reminders</legend>
            <label class="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" name="emailReminders" ${u.emailReminders !== false ? 'checked' : ''} class="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500" />
              <span class="text-sm text-slate-700"><span class="font-semibold">Email me</span> 24 hours before a task where I am Responsible (R) is due.</span>
            </label>
            <div id="desktop-reminder-control">${desktopReminderControl()}</div>
          </fieldset>` : ''}
        ${errorBox()}
        ${modalFooter('Save Profile')}
      </form>
    </div>
  `);
  document.getElementById('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const fullName = formControl(f, 'fullName').value.trim();
    if (!validateForm(f, [['fullName', lenBetween(fullName, 2, 80), 'Enter your full name (2–80 characters).']])) return;
    await withButton(f.querySelector('button[type="submit"]'), async () => {
      try {
        const jobs = [];
        const mePatch = {};
        if (fullName !== u.fullName) mePatch.fullName = fullName;
        const emailBox = formControl(f, 'emailReminders');
        if (emailBox && emailBox.checked !== (u.emailReminders !== false)) mePatch.emailReminders = emailBox.checked;
        if (Object.keys(mePatch).length) jobs.push(api.updateMe(mePatch));
        if (canEditRole && formControl(f, 'projectRole').value !== ws.myMembership.projectRole) jobs.push(api.updateMyMembership(ws.id, { projectRole: formControl(f, 'projectRole').value }));
        if (jobs.length === 0) { closeModal(); return; }
        await track(Promise.all(jobs));
        store.user = await track(api.getMe());
        closeModal();
        showToast('Profile updated', 'success');
        if (ws) await loadWorkspace(ws.id);
      } catch (err) {
        handleError(err, { form: f });
      }
    });
  });
}

// =========================================================================
// WORKSPACE ACTIONS
// =========================================================================
function setActiveWorkspace(wsId) {
  filters = emptyFilters();
  ui.peerDrafts = {};
  loadWorkspace(wsId);
}

function openCreateWorkspaceModal() {
  if (store.user.accountRole !== 'student') return;
  openModal(`
    <div class="p-6">
      ${modalHeader('Create Group Workspace', 'You become the owner. An invite code for 2–6 teammates is generated by the server.')}
      <form id="create-ws-form" class="space-y-4">
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1" for="cw-name">Workspace name *</label>
          <input id="cw-name" name="name" required minlength="2" maxlength="80" placeholder="e.g., TaskPulse — Group 11" class="${inputCls}" />
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1" for="cw-course">Course code *</label>
            <input id="cw-course" name="courseCode" required maxlength="20" value="PjM 101" class="${inputCls}" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1" for="cw-role">My project role *</label>
            <select id="cw-role" name="projectRole" class="${selectCls}">
              ${PROJECT_ROLES.map(r => `<option value="${r.id}">${esc(r.label)}</option>`).join('')}
            </select>
          </div>
        </div>
        ${errorBox()}
        ${modalFooter('Create Workspace')}
      </form>
    </div>
  `);
  document.getElementById('create-ws-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const name = formControl(f, 'name').value.trim();
    const courseCode = formControl(f, 'courseCode').value.trim();
    if (!validateForm(f, [
      ['name', lenBetween(name, 2, 80), 'Give the workspace a name (2–80 characters).'],
      ['courseCode', lenBetween(courseCode, 1, 20), 'Enter the course code (up to 20 characters).']
    ])) return;
    await withButton(f.querySelector('button[type="submit"]'), async () => {
      try {
        const ws = await track(api.createWorkspace({ name, courseCode, projectRole: formControl(f, 'projectRole').value }));
        closeModal();
        ui.tab = 'board';
        showToast(`Workspace created. Invite code: ${ws.inviteCode}`, 'success');
        await loadWorkspaces(ws.id);
      } catch (err) {
        handleError(err, { form: f });
      }
    });
  });
}

function openJoinWorkspaceModal() {
  const isStudent = store.user.accountRole === 'student';
  openModal(`
    <div class="p-6">
      ${modalHeader('Join Workspace', isStudent ? 'Ask your team for the invite code (format TP-XXXX).' : 'Instructors join as read-only observers and do not take a team seat.')}
      <form id="join-ws-form" class="space-y-4">
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1" for="jw-code">Invite code *</label>
          <input id="jw-code" name="inviteCode" required placeholder="TP-XXXX" autocomplete="off" class="${inputCls} font-mono uppercase tracking-widest" />
        </div>
        ${isStudent ? `
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1" for="jw-role">My project role *</label>
            <select id="jw-role" name="projectRole" class="${selectCls}">
              ${PROJECT_ROLES.map(r => `<option value="${r.id}">${esc(r.label)}</option>`).join('')}
            </select>
          </div>` : ''}
        ${errorBox()}
        ${modalFooter('Join')}
      </form>
    </div>
  `);
  document.getElementById('join-ws-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const code = formControl(f, 'inviteCode').value.trim();
    if (!validateForm(f, [
      ['inviteCode', code.length > 0, 'Enter the invite code from your team.'],
      ['inviteCode', /^TP-[A-Z0-9]{4}$/i.test(code), `“${code}” is not a valid code. It looks like TP-7KQ2.`]
    ])) return;
    await withButton(f.querySelector('button[type="submit"]'), async () => {
      try {
        const input = { inviteCode: code };
        if (isStudent) input.projectRole = formControl(f, 'projectRole').value;
        const ws = await track(api.joinWorkspace(input));
        closeModal();
        showToast(`Joined “${ws.name}”`, 'success');
        await loadWorkspaces(ws.id);
        if (store.teams) loadTeamsOverview(); // overview was loaded before: refresh it to include the new team
      } catch (err) {
        handleError(err, { form: f });
      }
    });
  });
}

function openRosterModal() {
  const ws = store.workspace;
  if (!ws) return;
  const readOnly = isReadOnly();
  const full = ws.memberCount >= ws.maxMembers;
  openModal(`
    <div class="p-6">
      ${modalHeader('Team & Workspace Settings', `${esc(ws.name)} · ${esc(ws.courseCode)}`)}
      <div class="mb-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div>
          <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Invite code</span>
          <div class="text-base font-extrabold font-mono text-indigo-700 tracking-wider">${esc(ws.inviteCode)}</div>
        </div>
        <div class="flex items-center gap-2">
          <span class="px-2.5 py-1 rounded-full text-xs font-bold ${full ? 'bg-red-100 text-red-700' : 'bg-indigo-100 text-indigo-700'}">${ws.memberCount} / ${ws.maxMembers} seats</span>
          <button type="button" onclick="copyToClipboard(${js(ws.inviteCode)}, 'Invite code copied')" class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-white border border-slate-300 rounded-lg hover:bg-slate-100">${Icons.copy} Copy</button>
        </div>
      </div>
      <p class="text-xs text-slate-500 mb-3">Teammates join with this code via <span class="font-semibold">Join</span>. Instructors join as read-only observers and do not take a seat.</p>

      <div class="space-y-2 mb-5 max-h-56 overflow-y-auto custom-scroll pr-1">
        ${store.members.map(m => `
          <div class="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 bg-white">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-8 h-8 rounded-full ${avatarColor(m.userId)} text-white text-xs font-bold flex items-center justify-center shrink-0">${getInitials(m.fullName)}</div>
              <div class="min-w-0">
                <div class="text-sm font-semibold text-slate-900 truncate">${esc(m.fullName)} ${m.userId === store.user.id ? '<span class="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded ml-1">You</span>' : ''}</div>
                <div class="text-xs text-slate-500 truncate">${esc(m.email)}</div>
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              ${m.memberRole === 'owner' ? '<span class="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-indigo-50 text-indigo-700">Owner</span>' : ''}
              <span class="px-2.5 py-1 rounded-lg text-xs font-semibold ${m.memberRole === 'observer' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-700'}">${esc(roleLabel(m))}</span>
            </div>
          </div>
        `).join('')}
      </div>

      ${readOnly ? `
        <div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-medium">Read-only observer: settings are disabled.</div>
        <div class="flex justify-end pt-4"><button type="button" onclick="closeModal()" class="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl">Close</button></div>
      ` : `
        <form id="ws-settings-form" class="border-t border-slate-200 pt-4 space-y-3">
          <h4 class="text-xs font-bold uppercase tracking-wider text-slate-700">Settings</h4>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1" for="ws-name">Workspace name</label>
              <input id="ws-name" name="name" required minlength="2" maxlength="80" value="${esc(ws.name)}" class="${inputCls}" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1" for="ws-sprint">Current sprint</label>
              <input id="ws-sprint" name="currentSprint" required maxlength="40" value="${esc(ws.currentSprint)}" class="${inputCls}" />
            </div>
          </div>
          <p class="text-[11px] text-slate-500">Peer reviews are collected per sprint. Starting a new sprint (e.g., “Sprint 2”) opens a new review round and closes the current one; its results stay viewable.</p>
          ${errorBox()}
          ${modalFooter('Save Settings')}
        </form>
      `}
    </div>
  `);
  const form = document.getElementById('ws-settings-form');
  if (!form) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const name = formControl(f, 'name').value.trim();
    const sprint = formControl(f, 'currentSprint').value.trim();
    if (!validateForm(f, [
      ['name', lenBetween(name, 2, 80), 'Workspace name must be 2–80 characters.'],
      ['currentSprint', lenBetween(sprint, 1, 40), 'Enter the sprint label, e.g. “Sprint 2”.']
    ])) return;
    const patch = {};
    if (name !== ws.name) patch.name = name;
    if (sprint !== ws.currentSprint) patch.currentSprint = sprint;
    if (Object.keys(patch).length === 0) { closeModal(); return; }
    await withButton(f.querySelector('button[type="submit"]'), async () => {
      try {
        await track(api.updateWorkspace(ws.id, patch));
        closeModal();
        showToast(patch.currentSprint ? `${patch.currentSprint} started. ${ws.currentSprint} is now closed for reviews.` : 'Workspace updated', 'success');
        ui.peerDrafts = {};
        ui.reviewSprint = null;
        await loadWorkspace(ws.id);
      } catch (err) {
        handleError(err, { form: f });
      }
    });
  });
}

// =========================================================================
// TASK ACTIONS
// =========================================================================
async function moveTask(taskId, newStatus) {
  if (isReadOnly()) { showToast('Read-only: instructors cannot move tasks.', 'warning'); return; }
  const task = store.tasks.find(t => t.id === taskId);
  if (!task || task.status === newStatus) return;
  const previous = task.status;
  task.status = newStatus;            // optimistic update
  render();
  try {
    const updated = await track(api.updateTask(store.wsId, taskId, { status: newStatus }));
    replaceTask(updated);
    showToast(`Moved to ${columnLabel(newStatus)}`, 'success');
  } catch (e) {
    const t = store.tasks.find(x => x.id === taskId);
    if (t) t.status = previous;       // roll back
    handleError(e);
  }
  render();
}

function stepTaskColumn(taskId, direction) {
  const task = store.tasks.find(t => t.id === taskId);
  if (!task) return;
  const next = COLUMNS[COLUMNS.findIndex(c => c.id === task.status) + direction];
  if (next) moveTask(taskId, next.id);
}

function openTaskModal(taskId = null, defaultStatus = 'todo') {
  const ws = store.workspace;
  if (!ws) return;
  const readOnly = isReadOnly();
  const members = seatMembers();
  const existing = taskId ? store.tasks.find(t => t.id === taskId) : null;
  if (!existing && readOnly) return;
  if (!existing && members.length === 0) { showToast('Add team members first.', 'warning'); return; }

  const me = members.find(m => m.userId === store.user.id);
  const v = existing || {
    title: '', description: '', status: defaultStatus, priority: 'medium', dueDate: relDate(3),
    raci: { responsibleId: (me || members[0]).userId, accountableId: (me || members[0]).userId, consultedIds: [], informedIds: [] }
  };
  const dis = readOnly ? 'disabled' : '';
  const personSelect = (name, selectedId, cls) => `
    <select id="tm-${name}" name="${name}" required ${dis} class="w-full px-3 py-2 text-sm border ${cls} rounded-xl bg-white focus:ring-2 focus:ring-indigo-500 outline-none disabled:bg-slate-50">
      ${members.map(m => `<option value="${esc(m.userId)}" ${m.userId === selectedId ? 'selected' : ''}>${esc(m.fullName)} (${esc(roleLabel(m))})</option>`).join('')}
      ${selectedId && !members.some(m => m.userId === selectedId) ? `<option value="" selected>Former member — reassign</option>` : ''}
    </select>`;
  const personChecks = (name, selectedIds) => `
    <div class="flex flex-wrap gap-1.5">
      ${members.map(m => `
        <label class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs cursor-pointer hover:border-indigo-300">
          <input type="checkbox" name="${name}" value="${esc(m.userId)}" ${selectedIds.includes(m.userId) ? 'checked' : ''} ${dis} class="rounded text-indigo-600 focus:ring-indigo-500" />
          <span>${esc(m.fullName)}</span>
        </label>`).join('')}
    </div>`;

  openModal(`
    <div class="p-6 max-h-[90vh] overflow-y-auto custom-scroll">
      ${modalHeader(readOnly ? 'Task Details (read-only)' : (existing ? 'Edit Task & RACI' : 'Create Task'), esc(ws.name))}
      <form id="task-modal-form" class="space-y-4" novalidate>
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1" for="tm-title">Title *</label>
          <input id="tm-title" name="title" required maxlength="200" ${dis} value="${esc(v.title)}" placeholder="e.g., Implement Kanban drag-and-drop" class="${inputCls} disabled:bg-slate-50" />
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1" for="tm-desc">Description</label>
          <textarea id="tm-desc" name="description" rows="2" maxlength="2000" ${dis} placeholder="Acceptance criteria, notes…" class="${inputCls} disabled:bg-slate-50">${esc(v.description)}</textarea>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1" for="tm-status">Column</label>
            <select id="tm-status" name="status" ${dis} class="${selectCls} disabled:bg-slate-50">
              ${COLUMNS.map(c => `<option value="${c.id}" ${c.id === v.status ? 'selected' : ''}>${c.label}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1" for="tm-prio">Priority</label>
            <select id="tm-prio" name="priority" ${dis} class="${selectCls} disabled:bg-slate-50">
              ${PRIORITIES.map(p => `<option value="${p.id}" ${p.id === v.priority ? 'selected' : ''}>${p.label}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1" for="tm-due">Due date *</label>
            <input id="tm-due" type="date" name="dueDate" required ${dis} value="${esc(v.dueDate)}" class="${inputCls} disabled:bg-slate-50" />
          </div>
        </div>

        <fieldset class="p-4 rounded-xl bg-indigo-50/60 border border-indigo-100 space-y-3">
          <legend class="sr-only">RACI assignment</legend>
          <div class="flex items-center justify-between">
            <span class="text-xs font-bold uppercase tracking-wider text-indigo-900">RACI Assignment</span>
            <span class="inline-flex items-center gap-1 text-[11px] text-indigo-700 bg-white px-2 py-0.5 rounded-full border border-indigo-200">${Icons.info} Exactly one R and one A</span>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="block text-xs font-semibold text-indigo-900 mb-1" for="tm-raciR">R — Responsible (does the work) *</label>
              ${personSelect('raciR', v.raci.responsibleId, 'border-indigo-200')}
            </div>
            <div>
              <label class="block text-xs font-semibold text-amber-900 mb-1" for="tm-raciA">A — Accountable (approves) *</label>
              ${personSelect('raciA', v.raci.accountableId, 'border-amber-300')}
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div><div class="block text-xs font-semibold text-slate-700 mb-1">C — Consulted</div>${personChecks('raciC', v.raci.consultedIds)}</div>
            <div><div class="block text-xs font-semibold text-slate-700 mb-1">I — Informed</div>${personChecks('raciI', v.raci.informedIds)}</div>
          </div>
        </fieldset>

        ${existing ? `<p class="text-[11px] text-slate-400">Created ${esc(new Date(existing.createdAt).toLocaleString())} · Updated ${esc(new Date(existing.updatedAt).toLocaleString())}${existing.completedAt ? ` · Completed ${esc(new Date(existing.completedAt).toLocaleString())}` : ''}</p>` : ''}
        ${errorBox()}

        <div class="flex items-center justify-between pt-2 border-t border-slate-200">
          ${existing && !readOnly ? `<button type="button" id="btn-delete-task" class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-xl transition">${Icons.trash} Delete</button>` : '<div></div>'}
          <div class="flex items-center gap-2">
            <button type="button" onclick="closeModal()" class="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl">${readOnly ? 'Close' : 'Cancel'}</button>
            ${!readOnly ? `<button type="submit" class="${primaryBtnCls}">${existing ? 'Save Changes' : 'Create Task'}</button>` : ''}
          </div>
        </div>
      </form>
    </div>
  `);

  const delBtn = document.getElementById('btn-delete-task');
  if (delBtn) {
    let armed = false;
    delBtn.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        delBtn.innerHTML = `${Icons.trash} Click again to delete`;
        delBtn.classList.add('bg-red-50');
        return;
      }
      await withButton(delBtn, async () => {
        try {
          await track(api.deleteTask(store.wsId, existing.id));
          store.tasks = store.tasks.filter(t => t.id !== existing.id);
          closeModal();
          showToast('Task deleted', 'info');
          render();
        } catch (err) {
          handleError(err, { form: document.getElementById('task-modal-form') });
        }
      });
    });
  }

  const form = document.getElementById('task-modal-form');
  if (!form || readOnly) return;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const field = (name) => formControl(f, name);
    const input = {
      title: field('title').value.trim(),
      description: field('description').value.trim(),
      status: field('status').value,
      priority: field('priority').value,
      dueDate: field('dueDate').value,
      raci: {
        responsibleId: field('raciR').value,
        accountableId: field('raciA').value,
        consultedIds: Array.from(f.querySelectorAll('input[name="raciC"]:checked')).map(cb => cb.value),
        informedIds: Array.from(f.querySelectorAll('input[name="raciI"]:checked')).map(cb => cb.value)
      }
    };
    // Instant client-side feedback; the server re-validates everything.
    if (!validateForm(f, [
      ['title', input.title.length > 0, 'Give the task a title.'],
      ['dueDate', input.dueDate.length > 0, 'Pick a due date — every task needs one.'],
      ['raciR', !!input.raci.responsibleId, 'Choose who does the work (Responsible).'],
      ['raciA', !!input.raci.accountableId, 'Choose who approves the result (Accountable).']
    ])) return;

    await withButton(f.querySelector('button[type="submit"]'), async () => {
      try {
        const saved = existing
          ? await track(api.updateTask(store.wsId, existing.id, input))
          : await track(api.createTask(store.wsId, input));
        replaceTask(saved);
        closeModal();
        showToast(existing ? 'Task updated' : 'Task created', 'success');
        render();
      } catch (err) {
        handleError(err, { form: f });
      }
    });
  });
}

// =========================================================================
// PEER REVIEW ACTIONS
// =========================================================================
const PEER_CRITERIA = [
  { key: 'technical', label: 'Technical delivery', desc: 'Quality and completion of own tasks' },
  { key: 'communication', label: 'Communication', desc: 'Responsiveness and clarity' },
  { key: 'reliability', label: 'Reliability', desc: 'Meets deadlines and RACI commitments' }
];
const newDraft = () => ({ technical: 4, communication: 4, reliability: 4, comment: '' });

function setPeerRating(revieweeId, criterion, value) {
  if (isReadOnly()) return;
  ui.peerDrafts[revieweeId] = ui.peerDrafts[revieweeId] || newDraft();
  ui.peerDrafts[revieweeId][criterion] = value;
  render();
}
function updatePeerComment(revieweeId, text) {
  ui.peerDrafts[revieweeId] = ui.peerDrafts[revieweeId] || newDraft();
  ui.peerDrafts[revieweeId].comment = text;
}

async function submitPeerReview(revieweeId, btn) {
  if (isReadOnly()) return;
  const draft = ui.peerDrafts[revieweeId] || newDraft();
  await withButton(btn, async () => {
    try {
      await track(api.submitPeerReview(store.wsId, {
        revieweeId,
        technical: draft.technical,
        communication: draft.communication,
        reliability: draft.reliability,
        comment: (draft.comment || '').trim()
      }));
      delete ui.peerDrafts[revieweeId];
      await refreshReviews();
      showToast('Review submitted anonymously', 'success');
    } catch (err) {
      handleError(err);
      // A teammate may have started a new sprint meanwhile: reload to show the fresh state.
      if (err && err.code === 'SPRINT_CLOSED') { ui.reviewSprint = null; await loadWorkspace(store.wsId); return; }
    }
  });
  render();
}

// =========================================================================
// MODAL + SHARED MARKUP
// =========================================================================
const inputCls = 'w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none';
const selectCls = 'w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-indigo-500 outline-none';
const primaryBtnCls = 'px-5 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-sm';

function modalHeader(title, subtitle) {
  return `
    <div class="flex items-start justify-between gap-3 mb-4">
      <div>
        <h3 id="modal-title" class="text-lg font-bold text-slate-900">${esc(title)}</h3>
        ${subtitle ? `<p class="text-xs text-slate-500 mt-0.5">${subtitle}</p>` : ''}
      </div>
      <button type="button" onclick="closeModal()" aria-label="Close" class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600">${Icons.close}</button>
    </div>`;
}
function modalFooter(submitLabel) {
  return `
    <div class="flex justify-end gap-2 pt-2">
      <button type="button" onclick="closeModal()" class="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl">Cancel</button>
      <button type="submit" class="${primaryBtnCls}">${esc(submitLabel)}</button>
    </div>`;
}

function openModal(innerHtml) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div id="modal-backdrop" class="fixed inset-0 z-40 bg-slate-900/50 flex items-center justify-center p-4 animate-fade-in">
      <div role="dialog" aria-modal="true" aria-labelledby="modal-title" class="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden" onclick="event.stopPropagation()">
        ${innerHtml}
      </div>
    </div>`;
  document.getElementById('modal-backdrop').addEventListener('click', closeModal);
  // Our own, consistent validation UI replaces the browser's native tooltips.
  root.querySelectorAll('form').forEach(form => { form.noValidate = true; bindLiveValidation(form); });
  const first = root.querySelector('input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])');
  if (first) first.focus();
}
function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

function openResetConfirmModal() {
  ui.menuOpen = false;
  render();
  openModal(`
    <div class="p-6">
      ${modalHeader('Reset demo data?', 'Mock backend only')}
      <p class="text-sm text-slate-600 mb-5">All accounts, workspaces and tasks stored in <b>this browser</b> are deleted and the sample workspace is restored. You will be signed out.</p>
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl">Cancel</button>
        <button type="button" onclick="confirmResetDemoData()" class="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-sm">Reset</button>
      </div>
    </div>`);
}
function confirmResetDemoData() {
  if (typeof api.resetData !== 'function') return;
  api.resetData();
  clearSession();
  filters = emptyFilters();
  closeModal();
  showToast('Demo data restored', 'success');
  render();
}

// =========================================================================
// RENDER: AUTH
// =========================================================================
function renderAuthScreen() {
  const isLogin = ui.authMode === 'login';
  const demo = api.mode === 'mock' ? api.demoAccounts : [];
  return `
    <div class="min-h-screen bg-gradient-to-br from-navy-900 via-indigo-950 to-slate-900 flex items-center justify-center p-4">
      <div class="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-white rounded-3xl shadow-2xl overflow-hidden">
        <div class="lg:col-span-5 bg-gradient-to-br from-indigo-600 to-navy-900 p-8 text-white flex flex-col justify-between">
          <div>
            <div class="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-white/10 border border-white/15 text-xs font-semibold mb-6">${Icons.logo}<span>PjM 101 · Group 11</span></div>
            <h1 class="text-3xl font-extrabold tracking-tight">TaskPulse</h1>
            <p class="text-indigo-200 text-sm mt-2 leading-relaxed">A lightweight workspace for university group projects: a Kanban board with RACI roles, deadlines and end-of-sprint peer reviews.</p>
            <ul class="mt-6 space-y-2.5 text-xs text-indigo-100">
              <li class="flex items-center gap-2"><span class="text-emerald-400">${Icons.check}</span> One Responsible and one Accountable per task</li>
              <li class="flex items-center gap-2"><span class="text-emerald-400">${Icons.check}</span> Overdue and next-24h deadline highlights</li>
              <li class="flex items-center gap-2"><span class="text-emerald-400">${Icons.check}</span> Read-only access for instructors</li>
            </ul>
          </div>
        </div>
        <div class="lg:col-span-7 p-8">
          <div class="flex items-center justify-between mb-6 gap-3">
            <h2 class="text-xl font-bold text-slate-900">${isLogin ? 'Sign in' : 'Create account'}</h2>
            <div class="inline-flex p-1 rounded-xl bg-slate-100 text-xs font-semibold" role="tablist">
              <button type="button" onclick="ui.authMode='login'; render();" class="px-3 py-1.5 rounded-lg ${isLogin ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500'}">Sign In</button>
              <button type="button" onclick="ui.authMode='register'; render();" class="px-3 py-1.5 rounded-lg ${!isLogin ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500'}">Register</button>
            </div>
          </div>
          <form id="auth-form" class="space-y-4" novalidate>
            ${!isLogin ? `
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1" for="au-name">Full name</label>
                <input id="au-name" name="fullName" required minlength="2" maxlength="80" autocomplete="name" class="${inputCls}" />
              </div>` : ''}
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1" for="au-email">University email</label>
              <input id="au-email" type="email" name="email" required autocomplete="email" class="${inputCls}" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1" for="au-pass">Password</label>
              <input id="au-pass" type="password" name="password" required ${!isLogin ? 'minlength="8"' : ''} autocomplete="${isLogin ? 'current-password' : 'new-password'}" class="${inputCls}" />
              ${!isLogin ? '<p class="text-[11px] text-slate-500 mt-1">At least 8 characters.</p>' : ''}
            </div>
            ${!isLogin ? `
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1" for="au-role">I am a</label>
                <select id="au-role" name="accountRole" class="${selectCls}">
                  <option value="student">Student</option>
                  <option value="instructor">Instructor / TA (read-only)</option>
                </select>
              </div>` : ''}
            ${errorBox()}
            <button type="submit" class="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm rounded-xl shadow-sm">${isLogin ? 'Sign In' : 'Create Account'}</button>
          </form>
          ${demo.length ? `
            <div class="mt-6 pt-6 border-t border-slate-200">
              <div class="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">Demo accounts (mock backend)</div>
              <p class="text-[11px] text-slate-500 mb-3">Sample data stored in this browser only. Password: <span class="font-mono">${esc(api.demoPassword)}</span></p>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                ${demo.map(d => `
                  <button type="button" onclick="demoLogin(${js(d.email)})" class="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/50 text-left transition">
                    <div class="w-9 h-9 rounded-full ${avatarColor(d.email)} text-white text-xs font-bold flex items-center justify-center shrink-0">${getInitials(d.label)}</div>
                    <div class="min-w-0">
                      <div class="text-xs font-bold text-slate-900 truncate">${esc(d.label)}</div>
                      <div class="text-[11px] text-slate-500 truncate">${esc(d.role)}</div>
                    </div>
                  </button>`).join('')}
              </div>
            </div>` : ''}
        </div>
      </div>
    </div>`;
}

// =========================================================================
// RENDER: HEADER
// =========================================================================
function renderHeader() {
  const user = store.user;
  const ws = store.workspace;
  const readOnly = isReadOnly();
  const alerts = getAlerts();
  const myAlerts = alerts.filter(a => a.mine);
  const teamAlerts = alerts.filter(a => !a.mine);
  // Students are reminded about their own (R) tasks; observers see the whole team.
  const badgeCount = readOnly ? alerts.length : myAlerts.length;
  const isStudent = user.accountRole === 'student';
  const alertRow = (a) => `
    <button type="button" onclick="ui.notifOpen=false; render(); openTaskModal(${js(a.task.id)});" class="w-full text-left p-3.5 hover:bg-slate-50 flex items-start gap-3">
      <span class="mt-0.5 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase shrink-0 ${a.ds.type === 'overdue' ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}">${esc(a.ds.label)}</span>
      <div class="min-w-0 flex-1">
        <div class="text-xs font-semibold text-slate-900 truncate">${esc(a.task.title)}</div>
        <div class="text-[11px] text-slate-500 mt-0.5">R: <span class="font-semibold text-indigo-700">${esc(memberName(a.task.raci.responsibleId))}</span> · Due ${esc(a.task.dueDate)}</div>
      </div>
    </button>`;
  const alertSection = (title, list, empty) => `
    <div class="px-4 pt-3 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">${title} (${list.length})</div>
    ${list.length ? list.map(alertRow).join('') : `<div class="px-4 pb-3 text-xs text-slate-400">${empty}</div>`}`;
  const tabs = [
    ...(user.accountRole === 'instructor' ? [{ id: 'teams', label: 'All Teams', icon: Icons.chart }] : []),
    { id: 'board', label: 'Kanban Board', icon: Icons.kanban },
    { id: 'peer', label: 'Peer Review', icon: Icons.peer },
    ...(CFG.features.ics ? [{ id: 'analytics', label: 'ICS (beta)', icon: Icons.chart }] : []),
    { id: 'instructor', label: 'Instructor View', icon: Icons.shield }
  ];

  return `
    <header class="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">${Icons.logo}</div>
          <div class="hidden sm:block leading-tight shrink-0">
            <div class="font-extrabold text-slate-900 text-base tracking-tight">TaskPulse</div>
            <div class="text-[10px] font-semibold text-slate-500 uppercase tracking-wider">${ws ? esc(ws.courseCode) : 'Group projects'}</div>
          </div>
          ${store.workspaces.length ? `
            <div class="h-6 w-px bg-slate-200 hidden sm:block"></div>
            <div class="flex items-center gap-1.5 min-w-0">
              <label for="ws-select" class="sr-only">Workspace</label>
              <select id="ws-select" onchange="setActiveWorkspace(this.value)" class="max-w-[150px] sm:max-w-[230px] truncate text-xs sm:text-sm font-semibold text-slate-800 bg-slate-100 border border-slate-200 rounded-xl px-3 py-1.5 outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer">
                ${store.workspaces.map(w => `<option value="${esc(w.id)}" ${w.id === store.wsId ? 'selected' : ''}>${esc(w.name)}</option>`).join('')}
              </select>
              ${ws ? `<button type="button" onclick="openRosterModal()" title="Team & settings" class="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-semibold inline-flex items-center gap-1 shrink-0">${Icons.users}<span class="hidden md:inline">${ws.memberCount}/${ws.maxMembers}</span></button>` : ''}
            </div>` : ''}
          <div class="hidden md:flex items-center gap-1.5">
            ${isStudent ? `<button type="button" onclick="openCreateWorkspaceModal()" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 text-xs font-semibold">${Icons.plus} New</button>` : ''}
            <button type="button" onclick="openJoinWorkspaceModal()" class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-indigo-50 hover:text-indigo-700 text-slate-600 text-xs font-semibold">Join</button>
          </div>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          ${ws ? `
            <div class="relative">
              <button type="button" onclick="ui.notifOpen = !ui.notifOpen; ui.menuOpen = false; render();" aria-label="Deadline reminders${badgeCount ? `: ${badgeCount}` : ''}" class="relative p-2 rounded-xl text-slate-600 hover:text-indigo-700 hover:bg-indigo-50">
                ${Icons.bell}
                ${badgeCount ? `<span class="absolute -top-0.5 -right-0.5 w-5 h-5 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white">${badgeCount}</span>` : ''}
              </button>
              ${ui.notifOpen ? `
                <div class="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-xl border border-slate-200 z-50 overflow-hidden animate-fade-in">
                  <div class="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span class="text-xs font-bold text-slate-800 uppercase tracking-wider">Deadline reminders</span>
                    <span class="text-[11px] font-semibold text-slate-500">overdue or due within 24h</span>
                  </div>
                  <div class="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    ${readOnly
                      ? alertSection('Team', alerts, 'No overdue tasks and nothing due in the next 24 hours.')
                      : alertSection('Assigned to you (R)', myAlerts, 'Nothing urgent for you.') + alertSection('Rest of the team', teamAlerts, 'Nothing urgent for the team.')}
                  </div>
                  ${!readOnly && desktopReminderState() === 'default' ? `
                    <div class="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                      <span class="text-[11px] text-slate-600">Get a desktop notification for your tasks</span>
                      <button type="button" onclick="enableDesktopReminders()" class="px-2.5 py-1 text-[11px] font-semibold text-indigo-700 bg-white border border-indigo-200 rounded-lg hover:bg-indigo-50">Enable</button>
                    </div>` : ''}
                </div>` : ''}
            </div>` : ''}

          <div class="relative">
            <button type="button" onclick="ui.menuOpen = !ui.menuOpen; ui.notifOpen = false; render();" class="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50">
              <div class="w-7 h-7 rounded-full ${avatarColor(user.id)} text-white text-[11px] font-bold flex items-center justify-center">${getInitials(user.fullName)}</div>
              <div class="hidden sm:block text-left leading-tight">
                <div class="text-xs font-bold text-slate-900 max-w-[110px] truncate">${esc(user.fullName)}</div>
                <div class="text-[10px] font-semibold ${readOnly ? 'text-amber-700' : 'text-indigo-600'}">${ws ? esc(readOnly ? 'Instructor' : (ws.myMembership.projectRole || 'Member')) : esc(user.accountRole)}</div>
              </div>
            </button>
            ${ui.menuOpen ? `
              <div class="absolute right-0 mt-2 w-60 bg-white rounded-2xl shadow-xl border border-slate-200 z-50 overflow-hidden animate-fade-in p-2 space-y-1">
                <button type="button" onclick="openProfileModal()" class="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 rounded-xl">${Icons.user} My profile</button>
                <button type="button" onclick="ui.menuOpen=false; render(); openJoinWorkspaceModal();" class="md:hidden w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 rounded-xl">${Icons.users} Join workspace</button>
                ${isStudent ? `<button type="button" onclick="ui.menuOpen=false; render(); openCreateWorkspaceModal();" class="md:hidden w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 rounded-xl">${Icons.plus} New workspace</button>` : ''}
                ${api.mode === 'mock' ? `<button type="button" onclick="openResetConfirmModal()" class="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 rounded-xl">${Icons.refresh} Reset demo data</button>` : ''}
                <button type="button" onclick="signOut()" class="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-xl">${Icons.logout} Sign out</button>
              </div>` : ''}
          </div>
        </div>
      </div>

      ${ws ? `
        <div class="max-w-7xl mx-auto px-4 sm:px-6 flex items-center border-t border-slate-100 overflow-x-auto">
          <nav class="flex items-center gap-1 py-1.5" aria-label="Sections">
            ${tabs.map(tab => `
              <button type="button" onclick="selectTab(${js(tab.id)})" ${ui.tab === tab.id ? 'aria-current="page"' : ''} class="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition ${ui.tab === tab.id ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}">${tab.icon} ${tab.label}</button>
            `).join('')}
          </nav>
        </div>` : ''}
      <div id="busy-bar" class="${ui.pending > 0 ? '' : 'hidden'} h-0.5 w-full bg-indigo-500 animate-pulse"></div>
    </header>`;
}

function renderReadOnlyBanner() {
  if (!store.workspace || ui.tab === 'teams') return '';
  if (isReadOnly()) {
    return `
      <div class="bg-amber-50 border-b border-amber-200">
        <div class="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center gap-2 text-xs text-amber-900 font-semibold">
          <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-200/80 text-[10px] font-bold uppercase tracking-wider">${Icons.lock} Read-only</span>
          You are an observer in this workspace: you can see everything, but cannot change tasks or reviews.
        </div>
      </div>`;
  }
  if (ui.tab === 'instructor') {
    return `
      <div class="bg-amber-50 border-b border-amber-200">
        <div class="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 text-xs text-amber-900 font-semibold">Preview of what your instructor sees. Anonymous peer comments are visible to instructors only.</div>
      </div>`;
  }
  return '';
}

// =========================================================================
// RENDER: EMPTY / LOADING STATES
// =========================================================================
function renderNoWorkspace() {
  const isStudent = store.user.accountRole === 'student';
  return `
    <div class="max-w-lg mx-auto mt-12 bg-white rounded-2xl border border-slate-200 p-8 text-center shadow-sm">
      <div class="w-12 h-12 mx-auto rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-4">${Icons.users}</div>
      <h2 class="text-lg font-bold text-slate-900">${isStudent ? 'Start your group workspace' : 'Join a team workspace'}</h2>
      <p class="text-sm text-slate-500 mt-1 mb-6">${isStudent ? 'Create a workspace and share its invite code, or join your team with a code.' : 'Ask a team for its invite code. You will get read-only access.'}</p>
      <div class="flex flex-wrap justify-center gap-2">
        ${isStudent ? `<button type="button" onclick="openCreateWorkspaceModal()" class="${primaryBtnCls} inline-flex items-center gap-1.5">${Icons.plus} Create workspace</button>` : ''}
        <button type="button" onclick="openJoinWorkspaceModal()" class="px-5 py-2 text-sm font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-xl">Join with code</button>
      </div>
    </div>`;
}

function renderLoading(text) {
  return `<div class="py-24 text-center text-sm text-slate-500" role="status"><div class="w-8 h-8 mx-auto mb-3 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin"></div>${esc(text)}</div>`;
}

// =========================================================================
// RENDER: KANBAN
// =========================================================================
function filterTasks() {
  const q = filters.search.toLowerCase();
  return store.tasks.filter(t => {
    if (q && !t.title.toLowerCase().includes(q) && !(t.description || '').toLowerCase().includes(q)) return false;
    const who = filters.memberId === 'all' ? null : filters.memberId;
    if (filters.raciRole === 'R') { if (t.raci.responsibleId !== (who || store.user.id)) return false; }
    else if (filters.raciRole === 'A') { if (t.raci.accountableId !== (who || store.user.id)) return false; }
    else if (who) {
      const involved = [t.raci.responsibleId, t.raci.accountableId, ...t.raci.consultedIds, ...t.raci.informedIds];
      if (!involved.includes(who)) return false;
    }
    if (filters.overdueOnly && getDueStatus(t.dueDate, t.status).type !== 'overdue') return false;
    return true;
  });
}

function renderTaskCard(task, colIdx, readOnly) {
  const ds = getDueStatus(task.dueDate, task.status);
  const isOverdue = ds.type === 'overdue';
  const isSoon = ds.type === 'soon';
  const prio = priorityOf(task.priority);
  return `
    <div class="task-card bg-white rounded-xl p-3.5 border shadow-sm ${isOverdue ? 'border-red-300 ring-1 ring-red-200' : 'border-slate-200'}"
         draggable="${!readOnly}"
         ondragstart="ui.draggedTaskId=${js(task.id)}; this.classList.add('dragging');"
         ondragend="this.classList.remove('dragging'); ui.draggedTaskId=null;">
      <div class="flex items-center justify-between gap-2 mb-2">
        <div class="flex items-center gap-1.5 flex-wrap">
          <span class="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${prio.cls}">${prio.label}</span>
          ${isOverdue ? '<span class="px-2 py-0.5 rounded-md text-[10px] font-extrabold uppercase bg-red-600 text-white">Overdue</span>' : ''}
          ${isSoon ? '<span class="px-2 py-0.5 rounded-md text-[10px] font-bold uppercase bg-amber-100 text-amber-800">&lt;24h</span>' : ''}
        </div>
        <button type="button" onclick="openTaskModal(${js(task.id)})" aria-label="${readOnly ? 'View task' : 'Edit task'}" class="p-1 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-slate-100">${Icons.edit}</button>
      </div>
      <h4 onclick="openTaskModal(${js(task.id)})" class="text-sm font-bold text-slate-900 leading-snug cursor-pointer hover:text-indigo-700">${esc(task.title)}</h4>
      ${task.description ? `<p class="text-xs text-slate-500 mt-1 line-clamp-2">${esc(task.description)}</p>` : ''}
      <div class="flex flex-wrap items-center gap-1.5 mt-3">
        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200" title="Responsible"><b>R:</b> ${esc(memberName(task.raci.responsibleId))}</span>
        <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-300" title="Accountable"><b>A:</b> ${esc(memberName(task.raci.accountableId))}</span>
        ${task.raci.consultedIds.length + task.raci.informedIds.length ? `<span class="text-[10px] text-slate-400">+${task.raci.consultedIds.length} C · ${task.raci.informedIds.length} I</span>` : ''}
      </div>
      <div class="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-slate-100">
        <div class="inline-flex items-center gap-1 text-[11px] font-medium ${isOverdue ? 'text-red-600 font-bold' : (isSoon ? 'text-amber-700 font-semibold' : 'text-slate-500')}">
          ${Icons.calendar} ${esc(task.status === 'done' ? 'Completed' : ds.label)}
        </div>
        ${!readOnly ? `
          <div class="flex items-center gap-1">
            <button type="button" onclick="stepTaskColumn(${js(task.id)}, -1)" ${colIdx === 0 ? 'disabled' : ''} aria-label="Move left" class="p-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-indigo-50 disabled:opacity-30 disabled:pointer-events-none">${Icons.arrowLeft}</button>
            <button type="button" onclick="stepTaskColumn(${js(task.id)}, 1)" ${colIdx === COLUMNS.length - 1 ? 'disabled' : ''} aria-label="Move right" class="p-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-indigo-50 disabled:opacity-30 disabled:pointer-events-none">${Icons.arrowRight}</button>
          </div>` : ''}
      </div>
    </div>`;
}

/** In-app reminder for the current user's own (R) tasks that are overdue or due within 24h. */
function renderMyReminderBanner(readOnly) {
  if (readOnly) return '';
  const mine = getAlerts().filter(a => a.mine);
  if (!mine.length) return '';
  const overdue = mine.filter(a => a.ds.type === 'overdue').length;
  const soon = mine.length - overdue;
  const parts = [];
  if (overdue) parts.push(`<b>${overdue}</b> overdue`);
  if (soon) parts.push(`<b>${soon}</b> due within 24 hours`);
  const showingMine = filters.raciRole === 'R' && filters.memberId === 'all';
  return `
    <div role="status" class="mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border ${overdue ? 'bg-red-50 border-red-200 text-red-900' : 'bg-amber-50 border-amber-200 text-amber-900'}">
      <div class="flex items-center gap-2.5 text-sm">
        <span class="${overdue ? 'text-red-600' : 'text-amber-600'}">${Icons.bell}</span>
        <span>Your tasks (you are R): ${parts.join(' and ')}.</span>
      </div>
      ${showingMine
        ? '<button type="button" onclick="filters=emptyFilters(); render();" class="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg hover:bg-slate-50">Show all tasks</button>'
        : '<button type="button" onclick="filters=emptyFilters(); filters.raciRole=\'R\'; render();" class="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg hover:bg-slate-50">Show only my tasks</button>'}
    </div>`;
}

function renderKanbanView() {
  const readOnly = isReadOnly();
  const members = seatMembers();
  const filtered = filterTasks();
  const anyFilter = filters.search || filters.memberId !== 'all' || filters.raciRole !== 'all' || filters.overdueOnly;
  const done = store.tasks.filter(t => t.status === 'done').length;

  return `
    <div class="animate-fade-in">
      <div class="flex flex-wrap items-end justify-between gap-2 mb-4">
        <div>
          <h1 class="text-lg font-extrabold text-slate-900">${esc(store.workspace.name)}</h1>
          <p class="text-xs text-slate-500">${esc(store.workspace.currentSprint)} · ${done}/${store.tasks.length} tasks done</p>
        </div>
      </div>
      ${renderMyReminderBanner(readOnly)}

      <div class="bg-white rounded-2xl border border-slate-200 p-3.5 mb-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div class="relative flex-1 min-w-[180px] max-w-xs">
            <span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">${Icons.search}</span>
            <label for="filter-search" class="sr-only">Search tasks</label>
            <input id="filter-search" type="search" value="${esc(filters.search)}" placeholder="Search tasks…" class="w-full pl-9 pr-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-slate-50 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none" />
          </div>
          <label for="filter-member" class="sr-only">Member</label>
          <select id="filter-member" onchange="filters.memberId=this.value; render();" class="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-slate-50 font-medium text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500">
            <option value="all">All members</option>
            ${members.map(m => `<option value="${esc(m.userId)}" ${filters.memberId === m.userId ? 'selected' : ''}>${esc(m.fullName)}</option>`).join('')}
          </select>
          <label for="filter-raci" class="sr-only">RACI role</label>
          <select id="filter-raci" onchange="filters.raciRole=this.value; render();" class="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-slate-50 font-medium text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500">
            <option value="all" ${filters.raciRole === 'all' ? 'selected' : ''}>Any role</option>
            <option value="R" ${filters.raciRole === 'R' ? 'selected' : ''}>Responsible (R)${filters.memberId === 'all' ? ' — me' : ''}</option>
            <option value="A" ${filters.raciRole === 'A' ? 'selected' : ''}>Accountable (A)${filters.memberId === 'all' ? ' — me' : ''}</option>
          </select>
          <button type="button" onclick="filters.overdueOnly=!filters.overdueOnly; render();" aria-pressed="${filters.overdueOnly}" class="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl border ${filters.overdueOnly ? 'bg-red-600 text-white border-red-700' : 'bg-white text-slate-700 border-slate-200 hover:bg-red-50 hover:text-red-700'}">${Icons.alert} Overdue only</button>
          ${anyFilter ? '<button type="button" onclick="filters=emptyFilters(); render();" class="text-xs font-semibold text-slate-500 hover:text-indigo-600 px-2">Clear</button>' : ''}
        </div>
        ${!readOnly ? `<button type="button" onclick="openTaskModal(null, 'todo')" class="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-sm shrink-0">${Icons.plus} New Task</button>` : ''}
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
        ${COLUMNS.map((col, colIdx) => {
          const colTasks = filtered.filter(t => t.status === col.id);
          return `
            <section class="kanban-col bg-slate-100/80 rounded-2xl border-2 border-slate-200/80 p-3 flex flex-col gap-3" aria-label="${col.label}"
                ${readOnly ? '' : `ondragover="event.preventDefault(); this.classList.add('drag-over');"
                ondragleave="this.classList.remove('drag-over');"
                ondrop="event.preventDefault(); this.classList.remove('drag-over'); if (ui.draggedTaskId) { moveTask(ui.draggedTaskId, ${js(col.id)}); ui.draggedTaskId = null; }"`}>
              <div class="flex items-center justify-between px-1">
                <div class="flex items-center gap-2">
                  <span class="w-2.5 h-2.5 rounded-full ${col.accent}"></span>
                  <h3 class="text-sm font-bold text-slate-800">${col.label}</h3>
                  <span class="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-xs font-bold text-slate-600">${colTasks.length}</span>
                </div>
                ${!readOnly ? `<button type="button" onclick="openTaskModal(null, ${js(col.id)})" aria-label="Add task to ${col.label}" class="p-1 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-white">${Icons.plus}</button>` : ''}
              </div>
              <div class="space-y-3 flex-1">
                ${colTasks.length === 0
                  ? `<div class="py-10 px-4 text-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-400">${anyFilter ? 'No matching tasks' : `No tasks in ${col.label}`}</div>`
                  : colTasks.map(t => renderTaskCard(t, colIdx, readOnly)).join('')}
              </div>
            </section>`;
        }).join('')}
      </div>
    </div>`;
}

// =========================================================================
// RENDER: PEER REVIEW
// =========================================================================
/** Sprint switcher for review views; past sprints are read-only. */
function renderSprintPicker() {
  const ws = store.workspace;
  const list = ws.sprints && ws.sprints.length ? ws.sprints : [ws.currentSprint];
  const shown = viewedSprint();
  if (list.length <= 1) return `<span class="inline-flex px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold">${esc(shown)}</span>`;
  return `
    <label class="inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
      <span>Sprint</span>
      <select onchange="selectReviewSprint(this.value)" class="px-2.5 py-1 text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-full outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer">
        ${list.slice().reverse().map(s => `<option value="${esc(s)}" ${s === shown ? 'selected' : ''}>${esc(s)} — ${s === ws.currentSprint ? 'current' : 'closed'}</option>`).join('')}
      </select>
    </label>`;
}

function renderPeerReviewView() {
  const readOnly = isReadOnly();
  const sprint = viewedSprint();
  const closed = isViewingClosedSprint();
  const teammates = seatMembers().filter(m => m.userId !== store.user.id);
  const stats = computeMemberStats();
  const submitted = store.myReviews.length;

  const formFor = (tm) => {
    const review = store.myReviews.find(r => r.revieweeId === tm.userId);
    const draft = ui.peerDrafts[tm.userId] || newDraft();
    if (closed && !review) {
      return `
        <div class="self-start bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-11 h-11 rounded-full ${avatarColor(tm.userId)} text-white text-sm font-bold flex items-center justify-center shrink-0">${getInitials(tm.fullName)}</div>
            <div class="min-w-0"><h3 class="text-base font-bold text-slate-900 truncate">${esc(tm.fullName)}</h3><p class="text-xs text-slate-500">${esc(roleLabel(tm))}</p></div>
          </div>
          <span class="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-xs font-semibold">Not reviewed · closed</span>
        </div>`;
    }
    return `
      <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <div class="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-11 h-11 rounded-full ${avatarColor(tm.userId)} text-white text-sm font-bold flex items-center justify-center shrink-0">${getInitials(tm.fullName)}</div>
            <div class="min-w-0">
              <h3 class="text-base font-bold text-slate-900 truncate">${esc(tm.fullName)}</h3>
              <p class="text-xs text-slate-500">${esc(roleLabel(tm))}</p>
            </div>
          </div>
          ${review
            ? `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">${Icons.check} Submitted</span>`
            : '<span class="px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-xs font-semibold">Pending</span>'}
        </div>
        ${review ? `
          <div class="pt-4 space-y-3">
            <div class="grid grid-cols-3 gap-2 text-center">
              ${PEER_CRITERIA.map(c => `
                <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div class="text-[10px] font-semibold uppercase text-slate-500">${c.label.split(' ')[0]}</div>
                  <div class="text-base font-extrabold text-indigo-700 mt-0.5">${review[c.key]} / 5</div>
                </div>`).join('')}
            </div>
            ${review.comment ? `<div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 italic">“${esc(review.comment)}”</div>` : ''}
            <p class="text-[11px] text-slate-400 flex items-center gap-1">${Icons.lock} Reviews cannot be changed. One review per teammate per sprint.</p>
          </div>
        ` : `
          <div class="py-4 space-y-4">
            ${PEER_CRITERIA.map(c => `
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="text-xs font-bold text-slate-800">${c.label}</div>
                  <div class="text-[11px] text-slate-500">${c.desc}</div>
                </div>
                <div class="flex items-center gap-0.5" role="radiogroup" aria-label="${c.label} for ${esc(tm.fullName)}">
                  ${[1, 2, 3, 4, 5].map(val => `
                    <button type="button" role="radio" aria-checked="${val === draft[c.key]}" aria-label="${val} of 5" onclick="setPeerRating(${js(tm.userId)}, ${js(c.key)}, ${val})" class="p-1 rounded-lg hover:bg-amber-50">${Icons.star(val <= draft[c.key])}</button>`).join('')}
                  <span class="ml-1.5 text-xs font-bold text-slate-700 w-7 text-right">${draft[c.key]}/5</span>
                </div>
              </div>`).join('')}
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1" for="pc-${esc(tm.userId)}">Feedback (anonymous)</label>
              <textarea id="pc-${esc(tm.userId)}" rows="2" maxlength="1000" oninput="updatePeerComment(${js(tm.userId)}, this.value)" placeholder="A specific strength and one suggestion for next sprint" class="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none">${esc(draft.comment)}</textarea>
            </div>
          </div>
          <div class="pt-3 border-t border-slate-100 flex justify-end">
            <button type="button" onclick="submitPeerReview(${js(tm.userId)}, this)" class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-sm">${Icons.check} Submit review</button>
          </div>
        `}
      </div>`;
  };

  return `
    <div class="space-y-6 animate-fade-in">
      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <div class="mb-2">${renderSprintPicker()}</div>
          <h2 class="text-xl font-extrabold text-slate-900">Peer Review</h2>
          <p class="text-sm text-slate-500 mt-1 max-w-2xl">Rate each teammate on three criteria (1–5) at the end of the sprint. Self-review is blocked. Your name is never shown next to your ratings.</p>
        </div>
        <div class="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-right">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Your progress</div>
          <div class="text-lg font-extrabold text-indigo-700">${readOnly ? 'Read-only' : `${submitted} / ${teammates.length} submitted`}</div>
        </div>
      </div>

      ${closed ? `
        <div class="p-4 rounded-2xl bg-slate-100 border border-slate-200 text-sm text-slate-700 font-medium flex flex-wrap items-center justify-between gap-2.5">
          <span class="flex items-center gap-2">${Icons.lock} ${esc(sprint)} is closed. You are viewing its results; new reviews go to ${esc(store.workspace.currentSprint)}.</span>
          <button type="button" onclick="selectReviewSprint(${js(store.workspace.currentSprint)})" class="px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-white border border-indigo-200 rounded-lg hover:bg-indigo-50">Go to ${esc(store.workspace.currentSprint)}</button>
        </div>` : ''}

      ${readOnly
        ? `<div class="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-900 font-medium flex items-center gap-2.5">${Icons.lock} Observers cannot submit reviews. Aggregates and anonymous comments are in the Instructor View.</div>`
        : (teammates.length === 0
          ? `<div class="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">No teammates yet. Share invite code <span class="font-mono font-bold text-indigo-700">${esc(store.workspace.inviteCode)}</span>.</div>`
          : `<div class="grid grid-cols-1 lg:grid-cols-2 gap-5">${teammates.map(formFor).join('')}</div>`)}

      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <h3 class="text-base font-bold text-slate-900 mb-1">Team averages · ${esc(sprint)}</h3>
        <p class="text-xs text-slate-500 mb-4">Anonymous aggregates. Reviewer identities are never shown.</p>
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          ${stats.map(s => `
            <div class="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div class="flex items-center justify-between mb-2 gap-2">
                <span class="text-sm font-bold text-slate-900 truncate">${esc(s.member.fullName)}</span>
                <span class="text-xs font-extrabold text-indigo-700 shrink-0">${s.peerAvg != null ? `${s.peerAvg} / 5` : 'No reviews'}</span>
              </div>
              <div class="w-full h-2 rounded-full bg-slate-200 overflow-hidden mb-2"><div class="h-full bg-amber-400 rounded-full" style="width:${s.peerAvg != null ? (s.peerAvg / 5) * 100 : 0}%"></div></div>
              <div class="text-[11px] text-slate-500">${s.reviewCount} review(s) received</div>
            </div>`).join('')}
        </div>
      </div>
    </div>`;
}

// =========================================================================
// RENDER: INSTRUCTOR VIEW (group progress metrics)
// =========================================================================
function renderInstructorView() {
  const ws = store.workspace;
  const tasks = store.tasks;
  const total = tasks.length;
  const done = tasks.filter(t => t.status === 'done').length;
  const overdue = tasks.filter(t => getDueStatus(t.dueDate, t.status).type === 'overdue').length;
  const pct = total ? Math.round((done / total) * 100) : 0;
  const stats = computeMemberStats();
  const idle = stats.filter(s => s.doneAsR === 0);
  const comments = (store.reviewSummary && store.reviewSummary.comments) || [];
  const sprint = viewedSprint();
  const reviewsGiven = stats.reduce((a, s) => a + s.givenCount, 0);
  const reviewsExpected = stats.reduce((a, s) => a + s.expectedGiven, 0);

  return `
    <div class="space-y-6 animate-fade-in">
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Completion</div>
          <div class="flex items-baseline justify-between mt-2"><span class="text-3xl font-extrabold text-indigo-700">${pct}%</span><span class="text-xs font-semibold text-slate-500">${done} / ${total} tasks</span></div>
          <div class="w-full h-2 rounded-full bg-slate-100 mt-3 overflow-hidden"><div class="h-full bg-indigo-600 rounded-full" style="width:${pct}%"></div></div>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Overdue tasks</div>
          <div class="flex items-baseline justify-between mt-2"><span class="text-3xl font-extrabold ${overdue ? 'text-red-600' : 'text-emerald-600'}">${overdue}</span><span class="text-xs font-semibold text-slate-500">of ${total - done} open</span></div>
          <div class="mt-3 text-xs font-medium ${overdue ? 'text-red-600' : 'text-emerald-600'}">${overdue ? 'Deadlines are slipping' : 'All open tasks on schedule'}</div>
        </div>
        <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
          <div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Team</div>
          <div class="flex items-baseline justify-between mt-2"><span class="text-3xl font-extrabold text-slate-900">${ws.memberCount}</span><span class="text-xs font-semibold text-slate-500">of ${ws.maxMembers} seats</span></div>
          <div class="mt-3 text-xs text-slate-500">${esc(ws.currentSprint)} · reviews <span class="font-bold ${reviewsGiven < reviewsExpected ? 'text-amber-700' : 'text-emerald-700'}">${reviewsGiven}/${reviewsExpected}</span> submitted</div>
        </div>
        <div class="bg-white rounded-2xl border ${idle.length ? 'border-amber-300' : 'border-emerald-200'} p-5 shadow-sm">
          <div class="text-xs font-semibold uppercase tracking-wider text-slate-600">No completed tasks yet</div>
          <div class="flex items-baseline justify-between mt-2"><span class="text-3xl font-extrabold ${idle.length ? 'text-amber-600' : 'text-emerald-700'}">${idle.length}</span><span class="text-xs font-semibold text-slate-600">member(s)</span></div>
          <div class="mt-3 text-xs font-semibold ${idle.length ? 'text-amber-700' : 'text-emerald-700'} truncate">${idle.length ? esc(idle.map(s => s.member.fullName).join(', ')) : 'Everyone has delivered something'}</div>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div class="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h3 class="text-base font-bold text-slate-900">Progress by member</h3>
          <p class="text-xs text-slate-500 mb-4">Tasks where the member is Responsible (R). Peer columns refer to ${esc(sprint)}.</p>
          <div class="overflow-x-auto">
            <table class="w-full text-xs">
              <thead><tr class="text-left text-slate-500 border-b border-slate-200">
                <th class="py-2 pr-2 font-semibold">Member</th><th class="py-2 px-2 font-semibold text-right">Done</th><th class="py-2 px-2 font-semibold text-right">Open</th><th class="py-2 px-2 font-semibold text-right">Overdue</th><th class="py-2 px-2 font-semibold text-right">Peer avg</th><th class="py-2 pl-2 font-semibold text-right" title="Peer reviews this member submitted in ${esc(sprint)}">Reviews given</th>${CFG.features.ics ? '<th class="py-2 pl-2 font-semibold text-right">ICS</th>' : ''}
              </tr></thead>
              <tbody>
                ${stats.map(s => `
                  <tr class="border-b border-slate-100">
                    <td class="py-2.5 pr-2"><div class="flex items-center gap-2"><div class="w-7 h-7 rounded-full ${avatarColor(s.member.userId)} text-white text-[10px] font-bold flex items-center justify-center shrink-0">${getInitials(s.member.fullName)}</div><span class="font-semibold text-slate-900">${esc(s.member.fullName)}</span><span class="text-slate-400">${esc(roleLabel(s.member))}</span></div></td>
                    <td class="py-2.5 px-2 text-right font-bold text-emerald-700">${s.doneAsR}</td>
                    <td class="py-2.5 px-2 text-right">${s.openAsR}</td>
                    <td class="py-2.5 px-2 text-right ${s.overdueAsR ? 'font-bold text-red-600' : ''}">${s.overdueAsR}</td>
                    <td class="py-2.5 px-2 text-right">${s.peerAvg != null ? `${s.peerAvg}/5` : '—'}</td>
                    <td class="py-2.5 pl-2 text-right ${s.givenCount < s.expectedGiven ? 'font-bold text-amber-700' : 'text-emerald-700'}">${s.givenCount}/${s.expectedGiven}</td>
                    ${CFG.features.ics ? `<td class="py-2.5 pl-2 text-right font-bold text-indigo-700">${s.ics.value}%</td>` : ''}
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
          <h3 class="text-base font-bold text-slate-900 mb-1">RACI workload</h3>
          <p class="text-xs text-slate-500 mb-4">How often each member is R, A, C or I across all tasks.</p>
          <div class="space-y-4">
            ${stats.map(s => {
              const sum = Math.max(s.raci.R + s.raci.A + s.raci.C + s.raci.I, 1);
              return `
                <div>
                  <div class="flex items-center justify-between text-xs font-semibold mb-1.5"><span class="text-slate-800 truncate">${esc(s.member.fullName)}</span><span class="text-slate-500 font-mono shrink-0">R:${s.raci.R} A:${s.raci.A} C:${s.raci.C} I:${s.raci.I}</span></div>
                  <div class="w-full h-4 rounded-lg bg-slate-100 overflow-hidden flex">
                    <div class="bg-indigo-600" style="width:${(s.raci.R / sum) * 100}%"></div>
                    <div class="bg-amber-400" style="width:${(s.raci.A / sum) * 100}%"></div>
                    <div class="bg-sky-400" style="width:${(s.raci.C / sum) * 100}%"></div>
                    <div class="bg-slate-400" style="width:${(s.raci.I / sum) * 100}%"></div>
                  </div>
                </div>`;
            }).join('')}
          </div>
          <div class="flex flex-wrap items-center gap-3 mt-5 pt-4 border-t border-slate-100 text-[11px] font-semibold text-slate-600">
            <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-sm bg-indigo-600"></span>R</span>
            <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-sm bg-amber-400"></span>A</span>
            <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-sm bg-sky-400"></span>C</span>
            <span class="inline-flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-sm bg-slate-400"></span>I</span>
          </div>
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-1">
          <h3 class="text-base font-bold text-slate-900">Anonymous peer feedback</h3>
          ${renderSprintPicker()}
        </div>
        ${!isReadOnly()
          ? '<p class="text-xs text-slate-500">Visible to instructors (observers) only.</p>'
          : (comments.length === 0
            ? '<p class="text-xs text-slate-500">No peer reviews submitted for this sprint yet.</p>'
            : `<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-4">
                ${stats.map(s => {
                  const received = comments.filter(c => c.revieweeId === s.member.userId);
                  return `
                    <div class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                      <div class="flex items-center justify-between border-b border-slate-200 pb-2"><span class="text-sm font-bold text-slate-900">${esc(s.member.fullName)}</span><span class="text-xs font-bold text-indigo-700">${s.peerAvg != null ? `${s.peerAvg} / 5` : 'N/A'}</span></div>
                      ${received.length === 0 ? '<p class="text-xs text-slate-400 italic">No feedback yet.</p>' : received.map(c => `
                        <div class="p-2.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-700">
                          ${c.comment ? `<p class="italic">“${esc(c.comment)}”</p>` : '<p class="text-slate-400 italic">No comment</p>'}
                          <div class="text-[10px] text-slate-400 mt-1.5">Tech ${c.technical}/5 · Comm ${c.communication}/5 · Rel ${c.reliability}/5</div>
                        </div>`).join('')}
                    </div>`;
                }).join('')}
              </div>`)}
      </div>
    </div>`;
}

// =========================================================================
// RENDER: ALL TEAMS (instructor overview across workspaces)
// =========================================================================
function renderTeamsView() {
  const t = store.teams;
  if (!t || (t.loading && !t.rows.length)) return renderLoading('Loading team overview…');
  const rows = t.rows;
  const badge = {
    attention: '<span class="inline-flex px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-100 text-red-700 border border-red-200">Needs attention</span>',
    watch: '<span class="inline-flex px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-200">Watch</span>',
    ok: '<span class="inline-flex px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">On track</span>'
  };
  const count = (s) => rows.filter(r => r.status === s).length;

  return `
    <div class="space-y-6 animate-fade-in">
      <div class="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 class="text-lg font-extrabold text-slate-900">All teams</h1>
          <p class="text-xs text-slate-500">Teams you observe, most urgent first. <b>Needs attention</b>: overdue tasks. <b>Watch</b>: someone has no completed task or peer reviews are missing.</p>
        </div>
        <button type="button" onclick="loadTeamsOverview()" ${t.loading ? 'disabled' : ''} class="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 disabled:opacity-50">${Icons.refresh} ${t.loading ? 'Refreshing…' : 'Refresh'}</button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="bg-white rounded-2xl border ${count('attention') ? 'border-red-300' : 'border-slate-200'} p-5 shadow-sm"><div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Needs attention</div><div class="text-3xl font-extrabold mt-2 ${count('attention') ? 'text-red-600' : 'text-slate-900'}">${count('attention')}</div></div>
        <div class="bg-white rounded-2xl border ${count('watch') ? 'border-amber-300' : 'border-slate-200'} p-5 shadow-sm"><div class="text-xs font-semibold uppercase tracking-wider text-slate-500">Watch</div><div class="text-3xl font-extrabold mt-2 ${count('watch') ? 'text-amber-600' : 'text-slate-900'}">${count('watch')}</div></div>
        <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm"><div class="text-xs font-semibold uppercase tracking-wider text-slate-500">On track</div><div class="text-3xl font-extrabold mt-2 text-emerald-600">${count('ok')}</div></div>
      </div>

      ${rows.length === 0 ? `
        <div class="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">You are not observing any team yet. Use <b>Join</b> with a team's invite code.</div>
      ` : `
        <div class="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
          <table class="w-full text-xs min-w-[720px]">
            <thead><tr class="text-left text-slate-500 border-b border-slate-200">
              <th class="py-3 px-4 font-semibold">Team</th>
              <th class="py-3 px-2 font-semibold">Status</th>
              <th class="py-3 px-2 font-semibold">Completion</th>
              <th class="py-3 px-2 font-semibold text-right">Overdue</th>
              <th class="py-3 px-2 font-semibold text-right">Due &lt;24h</th>
              <th class="py-3 px-2 font-semibold text-right">Peer reviews</th>
              <th class="py-3 px-4"></th>
            </tr></thead>
            <tbody>
              ${rows.map(r => `
                <tr class="border-b border-slate-100 align-top">
                  <td class="py-3 px-4">
                    <div class="font-bold text-slate-900 text-sm">${esc(r.ws.name)}</div>
                    <div class="text-slate-500">${esc(r.ws.courseCode)} · ${r.seats} member(s) · ${esc(r.ws.currentSprint)}</div>
                  </td>
                  <td class="py-3 px-2">${badge[r.status]}${r.reasons.length ? `<div class="text-[11px] text-slate-500 mt-1">${esc(r.reasons.join(' · '))}</div>` : ''}</td>
                  <td class="py-3 px-2 w-40">
                    <div class="flex items-center gap-2"><div class="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden"><div class="h-full bg-indigo-600 rounded-full" style="width:${r.pct}%"></div></div><span class="font-semibold text-slate-700 w-9 text-right">${r.pct}%</span></div>
                    <div class="text-[11px] text-slate-500 mt-1">${r.done}/${r.total} tasks</div>
                  </td>
                  <td class="py-3 px-2 text-right ${r.overdue ? 'font-bold text-red-600' : 'text-slate-600'}">${r.overdue}</td>
                  <td class="py-3 px-2 text-right ${r.dueSoon ? 'font-semibold text-amber-700' : 'text-slate-600'}">${r.dueSoon}</td>
                  <td class="py-3 px-2 text-right ${r.reviewsGiven < r.reviewsExpected ? 'font-semibold text-amber-700' : 'text-emerald-700'}">${r.reviewsGiven}/${r.reviewsExpected}</td>
                  <td class="py-3 px-4 text-right"><button type="button" onclick="openTeam(${js(r.ws.id)})" class="px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-indigo-50 rounded-lg hover:bg-indigo-100 whitespace-nowrap">Open team</button></td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>`}
    </div>`;
}

// =========================================================================
// RENDER: ICS (extension point, only when features.ics = true)
// =========================================================================
function renderAnalyticsView() {
  const stats = computeMemberStats();
  return `
    <div class="space-y-6 animate-fade-in">
      <div class="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">Beta: ICS is Out of Scope in the Project Charter and is shown for discussion only.</div>
      <div class="bg-gradient-to-r from-navy-900 to-indigo-900 rounded-2xl p-6 text-white">
        <h2 class="text-xl font-extrabold">Individual Contribution Score (ICS)</h2>
        <p class="text-sm text-indigo-100 mt-1">ICS = 60% task score (done tasks: R = 1.0, A = 0.5, relative to the top member) + 40% peer average (1–5 → 0–100%).</p>
      </div>
      <div class="grid grid-cols-1 lg:grid-cols-3 gap-5">
        ${stats.map(s => `
          <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
            <div class="flex items-center justify-between"><span class="text-base font-bold text-slate-900">${esc(s.member.fullName)}</span><span class="text-2xl font-extrabold text-indigo-700">${s.ics.value}%</span></div>
            <div class="w-full h-3 rounded-full bg-slate-100 overflow-hidden"><div class="h-full bg-indigo-600 rounded-full" style="width:${s.ics.value}%"></div></div>
            <div class="text-xs text-slate-500">Task ${s.ics.taskScore}% (${s.ics.points.toFixed(1)} pts) · Peer ${s.ics.peerScore}%</div>
          </div>`).join('')}
      </div>
    </div>`;
}

// =========================================================================
// MAIN RENDER
// =========================================================================
function renderFooter() {
  const backend = api.mode === 'mock'
    ? 'Mock backend — data stays in this browser only'
    : `API: ${esc(CFG.apiBaseUrl)}`;
  return `
    <footer class="border-t border-slate-200 bg-white mt-auto">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <div><span class="font-bold text-slate-700">TaskPulse</span> · MVP · PjM 101</div>
        <div class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full ${api.mode === 'mock' ? 'bg-amber-400' : 'bg-emerald-500'}"></span>${backend}</div>
      </div>
    </footer>`;
}

function render() {
  const root = document.getElementById('app');
  if (store.booting) {
    root.innerHTML = renderLoading('Loading TaskPulse…');
    return;
  }
  if (!store.user) {
    root.innerHTML = renderAuthScreen();
    const authForm = document.getElementById('auth-form');
    authForm.addEventListener('submit', handleAuthSubmit);
    bindLiveValidation(authForm);
    return;
  }

  let main;
  if (store.loadingWs && !store.workspace) main = renderLoading('Loading workspace…');
  else if (!store.workspace) main = store.wsError
    ? `<div class="py-16 text-center text-sm text-slate-600">Could not load the workspace. <button type="button" onclick="loadWorkspaces()" class="font-semibold text-indigo-600 hover:underline">Retry</button></div>`
    : renderNoWorkspace();
  else if (ui.tab === 'teams' && store.user.accountRole === 'instructor') main = renderTeamsView();
  else if (ui.tab === 'peer') main = renderPeerReviewView();
  else if (ui.tab === 'instructor') main = renderInstructorView();
  else if (ui.tab === 'analytics' && CFG.features.ics) main = renderAnalyticsView();
  else main = renderKanbanView();

  root.innerHTML = `
    ${renderHeader()}
    ${renderReadOnlyBanner()}
    <main class="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 ${store.loadingWs ? 'opacity-60 pointer-events-none' : ''}">${main}</main>
    ${renderFooter()}`;

  const searchInput = document.getElementById('filter-search');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      const pos = e.target.selectionStart;
      filters.search = e.target.value;
      render();
      const again = document.getElementById('filter-search');
      if (again) { again.focus(); again.setSelectionRange(pos, pos); }
    });
  }
}

// Close popovers on outside click; Escape closes modal/popovers.
document.addEventListener('click', (e) => {
  if ((ui.notifOpen || ui.menuOpen) && !e.target.closest('header')) {
    ui.notifOpen = false;
    ui.menuOpen = false;
    render();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (document.getElementById('modal-backdrop')) closeModal();
  else if (ui.notifOpen || ui.menuOpen) { ui.notifOpen = false; ui.menuOpen = false; render(); }
});

window.addEventListener('DOMContentLoaded', boot);
