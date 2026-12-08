/**
 * TaskPulse — View: states
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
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
