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
