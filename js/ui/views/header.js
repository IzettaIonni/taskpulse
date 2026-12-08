/**
 * TaskPulse — View: header
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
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
    ${list.length ? list.map(alertRow).join('') : `<div class="px-4 pb-3 text-xs text-slate-500">${empty}</div>`}`;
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
                <div class="px-3 pt-1 pb-2">
                  <div class="text-[11px] font-semibold text-slate-500 mb-1.5">Theme</div>
                  <div role="group" aria-label="Theme" class="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100">
                    ${[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([id, label]) => `<button type="button" aria-pressed="${themePref() === id}" onclick="setTheme(${js(id)})" class="px-2 py-1 rounded-lg text-[11px] font-semibold ${themePref() === id ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-700 hover:text-slate-900'}">${label}</button>`).join('')}
                  </div>
                </div>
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
      <div id="busy-bar" class="hidden h-0.5 w-full bg-indigo-500 animate-pulse"></div>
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
