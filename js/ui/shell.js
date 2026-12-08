/**
 * TaskPulse — Main render pipeline, footer, global listeners and boot.
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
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

/**
 * The signed-in page is four regions (header, banner, main, footer). Each is rebuilt only when its HTML changes,
 * so an update to the board does not rebuild the header, lose focus or jump the scroll position.
 */
const regionCache = {};

function setRegion(id, html) {
  if (regionCache[id] === html) return false;
  regionCache[id] = html;
  document.getElementById(id).innerHTML = html;
  return true;
}

function setMode(mode, shellHtml) {
  const root = document.getElementById('app');
  if (root.dataset.mode === mode) return false;
  root.dataset.mode = mode;
  root.innerHTML = shellHtml;
  Object.keys(regionCache).forEach(k => delete regionCache[k]);
  return true;
}

function renderMain() {
  if (store.loadingWs && !store.workspace) return renderLoading('Loading workspace…');
  if (!store.workspace) {
    return store.wsError
      ? `<div class="py-16 text-center text-sm text-slate-600">Could not load the workspace. <button type="button" onclick="loadWorkspaces()" class="font-semibold text-indigo-600 hover:underline">Retry</button></div>`
      : renderNoWorkspace();
  }
  if (ui.tab === 'teams' && store.user.accountRole === 'instructor') return renderTeamsView();
  if (ui.tab === 'peer') return renderPeerReviewView();
  if (ui.tab === 'instructor') return renderInstructorView();
  if (ui.tab === 'analytics' && CFG.features.ics) return renderAnalyticsView();
  return renderKanbanView();
}

function render() {
  const root = document.getElementById('app');
  if (store.booting) {
    root.dataset.mode = 'loading';
    root.innerHTML = renderLoading('Loading TaskPulse…');
    return;
  }
  if (!store.user || ui.resetToken) {   // a reset link opens its page even in a signed-in browser
    root.dataset.mode = 'auth';
    root.innerHTML = renderAuthScreen();
    for (const [id, handler] of [['auth-form', handleAuthSubmit], ['forgot-form', handleForgotSubmit], ['reset-form', handleResetSubmit]]) {
      const form = document.getElementById(id);
      if (!form) continue;
      form.addEventListener('submit', handler);
      bindLiveValidation(form);
    }
    return;
  }

  setMode('app', `
    <div id="app-header"></div>
    <div id="app-banner"></div>
    <main id="app-main" class="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6"></main>
    <div id="app-footer" class="mt-auto"></div>`);

  setRegion('app-header', renderHeader());
  updateBusyBar();
  setRegion('app-banner', renderReadOnlyBanner());
  const main = document.getElementById('app-main');
  main.classList.toggle('opacity-60', !!store.loadingWs);
  main.classList.toggle('pointer-events-none', !!store.loadingWs);
  if (setRegion('app-main', renderMain())) bindMainHandlers();
  setRegion('app-footer', renderFooter());
  updateSyncLabel();
}

function bindMainHandlers() {
  const searchInput = document.getElementById('filter-search');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      const pos = e.target.selectionStart;
      filters.search = e.target.value;
      render();
      const again = document.getElementById('filter-search');
      if (again && again !== document.activeElement) { again.focus(); again.setSelectionRange(pos, pos); }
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
