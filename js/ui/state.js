/**
 * TaskPulse — Application state, derived data, data loading, polling helpers and desktop reminders.
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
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
  const base = { tab: 'board', wsId: null, sort: 'created', authMode: 'login', notifOpen: false, menuOpen: false, draggedTaskId: null, peerDrafts: {}, pending: 0, reviewSprint: null };
  try {
    const saved = JSON.parse(localStorage.getItem(UI_PREFS_KEY) || '{}');
    if (saved.tab) base.tab = saved.tab;
    if (saved.wsId) base.wsId = saved.wsId;
    if (['created', 'due', 'priority'].includes(saved.sort)) base.sort = saved.sort;
  } catch (e) { /* ignore */ }
  return base;
}
function saveUiPrefs() {
  try { localStorage.setItem(UI_PREFS_KEY, JSON.stringify({ tab: ui.tab, wsId: store.wsId, sort: ui.sort })); } catch (e) { /* ignore */ }
}

// =========================================================================
// DERIVED DATA
// =========================================================================
function isReadOnly() {
  return !!(store.workspace && store.workspace.myMembership.memberRole === 'observer');
}
/** WIP limit of a column, or null (contract v1.2; older backends send no wipLimits). */
function wipLimit(status) {
  const limits = store.workspace && store.workspace.wipLimits;
  return (limits && limits[status]) || null;
}
/** Message for a move into a full column, or null when the card may enter. */
function wipBlock(status) {
  const limit = wipLimit(status);
  if (!limit || store.tasks.filter(t => t.status === status).length < limit) return null;
  return `${columnLabel(status)} is at its WIP limit (${limit}). Finish or move a task out of it first.`;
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
// =========================================================================
// LIVE UPDATES (polling)
// The open workspace is re-fetched every CFG.pollIntervalMs and when the tab becomes visible again.
// A poll never interrupts the user: it is skipped while a dialog is open, a card is being dragged,
// or a form field on the page has focus (search box, peer-review comment).
// =========================================================================
let pollTimer = null;
let lastSnapshot = null;
let lastSyncAt = null;

function snapshotOf(data) { return JSON.stringify(data); }

function userIsBusy() {
  if (ui.draggedTaskId) return true;
  const modal = document.getElementById('modal-root');
  if (modal && modal.innerHTML) return true;
  const el = document.activeElement;
  return !!(el && el.closest && el.closest('#app-main') && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

async function pollOnce() {
  const wsId = store.wsId;
  if (!wsId || !store.user || store.loadingWs || document.hidden || userIsBusy()) return;
  try {
    const sprint = ui.reviewSprint || undefined;
    const [workspace, members, tasks, myReviews, reviewSummary] = await Promise.all([
      api.getWorkspace(wsId), api.listMembers(wsId), api.listTasks(wsId),
      api.listMyPeerReviews(wsId, sprint), api.getPeerReviewSummary(wsId, sprint)
    ]);
    if (store.wsId !== wsId || userIsBusy()) return; // user switched workspace or started typing meanwhile
    lastSyncAt = Date.now();
    const snap = snapshotOf([workspace, members, tasks, myReviews, reviewSummary]);
    if (snap !== lastSnapshot) {
      lastSnapshot = snap;
      Object.assign(store, { workspace, members, tasks, myReviews, reviewSummary });
      const idx = store.workspaces.findIndex(w => w.id === wsId);
      if (idx !== -1) store.workspaces[idx] = workspace;
      render();
      checkDesktopReminders();
    }
    updateSyncLabel();
  } catch (e) {
    if (e && e.code === 'UNAUTHORIZED') handleError(e); // otherwise stay quiet; the next poll retries
  }
}

function startPolling() {
  if (pollTimer || !CFG.pollIntervalMs) return;
  pollTimer = setInterval(pollOnce, CFG.pollIntervalMs);
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  lastSnapshot = null;
  lastSyncAt = null;
}

function updateSyncLabel() {
  const el = document.getElementById('sync-label');
  if (!el || !lastSyncAt) return;
  const sec = Math.round((Date.now() - lastSyncAt) / 1000);
  el.textContent = sec < 10 ? 'Updated just now' : sec < 60 ? `Updated ${sec}s ago` : `Updated ${Math.round(sec / 60)} min ago`;
}

document.addEventListener('visibilitychange', () => { if (!document.hidden) pollOnce(); });
setInterval(updateSyncLabel, 5000);

function clearSession() {
  stopPolling();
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
    await loadWorkspaces(pendingRoute ? pendingRoute.wsId : ui.wsId);
    store.booting = false;
    await applyPendingRoute();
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
  const switching = !!store.wsId && wsId !== store.wsId;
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
    lastSnapshot = snapshotOf([workspace, members, tasks, myReviews, reviewSummary]);
    lastSyncAt = Date.now();
    startPolling();
    const idx = store.workspaces.findIndex(w => w.id === wsId);
    if (idx !== -1) store.workspaces[idx] = workspace;
    if (ui.tab === 'analytics' && !CFG.features.ics) ui.tab = 'board';
    if (ui.tab === 'teams' && store.user.accountRole !== 'instructor') ui.tab = 'board';
    saveUiPrefs();
    if (!/\/task\//.test(location.hash) || switching) writeHash(switching);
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
  writeHash(true);
  render();
  if (tab === 'teams' && !store.teams) loadTeamsOverview();
}

// =========================================================================
// ROUTING — shareable links and the Back button
// #/ws/<id>/<tab> and #/ws/<id>/task/<taskId>. Tabs push history entries; opening a task replaces the
// current entry, so Back leaves the task and the tab it was opened from.
// =========================================================================
const ROUTE_RE = /^#\/ws\/([^/]+)(?:\/(board|peer|instructor|teams|analytics)|\/task\/([^/]+))?\/?$/;
let pendingRoute = parseHash(location.hash); // a link opened before signing in
let lastRouteHash = location.hash;            // Back fires both popstate and hashchange: handle each address once
ui.resetToken = resetTokenFromHash();         // #/reset/<token>: the link from a password-reset email

function resetTokenFromHash() {
  const m = /^#\/reset\/([A-Za-z0-9_-]{16,200})$/.exec(location.hash || '');
  return m ? m[1] : null;
}

function parseHash(hash) {
  const m = ROUTE_RE.exec(hash || '');
  if (!m) return null;
  return { wsId: decodeURIComponent(m[1]), tab: m[2] || (m[3] ? 'board' : null), taskId: m[3] ? decodeURIComponent(m[3]) : null };
}
function tabHash() { return store.wsId ? `#/ws/${encodeURIComponent(store.wsId)}/${ui.tab}` : ''; }
function setHash(hash, push) {
  if (!hash || location.hash === hash) return;
  lastRouteHash = hash;
  try { history[push ? 'pushState' : 'replaceState'](null, '', hash); } catch (e) { /* file:// in some browsers */ }
}
function writeHash(push) { setHash(tabHash(), push); }
function writeTaskHash(taskId) { if (store.wsId) setHash(`#/ws/${encodeURIComponent(store.wsId)}/task/${encodeURIComponent(taskId)}`, false); }
function clearHash() { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* ignore */ } }

function allowedTab(tab) {
  if (tab === 'teams' && !(store.user && store.user.accountRole === 'instructor')) return 'board';
  if (tab === 'analytics' && !CFG.features.ics) return 'board';
  return tab;
}

/** Shows what a link points to. Unknown workspaces and tasks fall back to the board with a message. */
async function applyRoute(route) {
  if (!route || !store.user) return;
  if (!store.workspaces.some(w => w.id === route.wsId)) {
    showToast('That link points to a workspace you are not a member of. Showing your board instead.', 'warning');
    ui.tab = 'board';
    saveUiPrefs();
    writeHash(false);
    render();
    return;
  }
  if (route.tab) ui.tab = allowedTab(route.tab);
  if (route.wsId !== store.wsId) {
    filters = emptyFilters();
    ui.peerDrafts = {};
    await loadWorkspace(route.wsId);
  } else {
    saveUiPrefs();
    render();
    if (ui.tab === 'teams' && !store.teams) loadTeamsOverview();
  }
  const viewing = document.getElementById('task-view');
  if (route.taskId) {
    if (store.tasks.some(t => t.id === route.taskId)) openTaskView(route.taskId);
    else {
      if (viewing) closeModal();
      showToast('Task not found — it may have been deleted.', 'warning');
      writeHash(false);
    }
  } else {
    if (viewing) closeModal();
    writeHash(false);
  }
}

/** After sign-in: open the link the person arrived with, if any. */
async function applyPendingRoute() {
  const route = pendingRoute;
  pendingRoute = null;
  if (route) await applyRoute(route);
  else writeHash(false);
}

function onLocationChange() {
  if (location.hash === lastRouteHash) return;
  lastRouteHash = location.hash;
  const resetToken = resetTokenFromHash();
  if (resetToken) { ui.resetToken = resetToken; render(); return; }
  const route = parseHash(location.hash);
  if (!store.user) { pendingRoute = route; return; }
  if (route) applyRoute(route);
}
window.addEventListener('hashchange', onLocationChange);
window.addEventListener('popstate', onLocationChange);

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
