/**
 * TaskPulse — View: board
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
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

/** R/A chip: initials avatar + role letter + short name; the full name goes to the tooltip and screen readers. */
function raciAvatar(letter, role, userId, cls) {
  const name = memberName(userId);
  const parts = name.trim().split(/\s+/);
  const short = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : name;
  const label = `${role}: ${name}`;
  return `<span role="img" aria-label="${esc(label)}" title="${esc(label)}" class="inline-flex items-center gap-1.5 p-px pr-2 rounded-full border text-[11px] leading-4 font-semibold ${cls}">
      <span data-initials class="w-5 h-5 rounded-full ${avatarColor(userId)} text-white text-[9px] font-bold flex items-center justify-center">${esc(getInitials(name))}</span><b>${letter}</b> ${esc(short)}</span>`;
}

const SORTS = [
  { id: 'created', label: 'Created' },
  { id: 'due', label: 'Due date' },
  { id: 'priority', label: 'Priority' }
];
const PRIORITY_RANK = { critical: 0, high: 1, medium: 2, low: 3 };
/** Stable sort inside a column; ties keep creation order. */
function sortTasks(tasks) {
  const byDue = (a, b) => (a.dueDate || '9999').localeCompare(b.dueDate || '9999');
  const byPrio = (a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
  const byCreated = (a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0);
  const cmp = ui.sort === 'due' ? (a, b) => byDue(a, b) || byPrio(a, b)
    : ui.sort === 'priority' ? (a, b) => byPrio(a, b) || byDue(a, b)
    : byCreated;
  return tasks.map((t, i) => [t, i]).sort((x, y) => cmp(x[0], y[0]) || x[1] - y[1]).map(x => x[0]);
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
        <button type="button" onclick="${readOnly ? 'openTaskView' : 'openTaskModal'}(${js(task.id)})" aria-label="${readOnly ? 'View task' : 'Edit task'}" class="p-1 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-slate-100">${Icons.edit}</button>
      </div>
      <h4 class="text-sm font-bold text-slate-900 leading-snug"><button type="button" onclick="openTaskView(${js(task.id)})" class="block w-full text-left hover:text-indigo-700 focus-visible:underline">${esc(task.title)}</button></h4>
      ${task.description ? `<p class="text-xs text-slate-500 mt-1 line-clamp-1 md:line-clamp-2">${esc(task.description)}</p>` : ''}
      <div class="flex flex-wrap items-center gap-1.5 mt-3">
        ${raciAvatar('R', 'Responsible', task.raci.responsibleId, 'bg-indigo-50 text-indigo-800 border-indigo-200')}
        ${raciAvatar('A', 'Accountable', task.raci.accountableId, 'bg-amber-50 text-amber-900 border-amber-300')}
        ${task.raci.consultedIds.length + task.raci.informedIds.length ? `<span class="text-[10px] text-slate-500">+${task.raci.consultedIds.length} C · ${task.raci.informedIds.length} I</span>` : ''}
      </div>
      <div class="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-slate-100">
        <div class="inline-flex items-center gap-1 text-[11px] font-medium ${isOverdue ? 'text-red-600 font-bold' : (isSoon ? 'text-amber-700 font-semibold' : 'text-slate-500')}">
          ${Icons.calendar} ${esc(task.status === 'done' ? 'Completed' : ds.label)}
        </div>
        ${!readOnly ? `
          <label class="md:hidden">
            <span class="sr-only">Move task to column</span>
            <select aria-label="Move task to column" onchange="moveTask(${js(task.id)}, this.value)" class="text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg px-2 py-1.5">
              ${COLUMNS.map(c => `<option value="${c.id}" ${c.id === task.status ? 'selected' : ''}>${c.id === task.status ? 'Move to…' : c.label}</option>`).join('')}
            </select>
          </label>
          <div class="hidden md:flex items-center gap-1">
            <button type="button" onclick="stepTaskColumn(${js(task.id)}, -1)" ${colIdx === 0 ? 'disabled' : ''} aria-label="Move left" class="p-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-indigo-50 disabled:opacity-30 disabled:pointer-events-none">${Icons.arrowLeft}</button>
            <button type="button" onclick="stepTaskColumn(${js(task.id)}, 1)" ${colIdx === COLUMNS.length - 1 ? 'disabled' : ''} aria-label="Move right" class="p-1 rounded-lg border border-slate-200 text-slate-600 hover:bg-indigo-50 disabled:opacity-30 disabled:pointer-events-none">${Icons.arrowRight}</button>
          </div>` : ''}
      </div>
    </div>`;
}

const ONBOARDING_HIDDEN_KEY = (wsId) => `taskpulse.onboarding.hidden.${wsId}`;

function hideOnboarding() {
  try { localStorage.setItem(ONBOARDING_HIDDEN_KEY(store.wsId), '1'); } catch (e) { /* storage blocked */ }
  render();
}

/** First-minute guidance for a new workspace (Charter: onboarding under 2 minutes). Members only. */
function renderOnboarding(readOnly) {
  const ws = store.workspace;
  if (readOnly || !ws) return '';
  try { if (localStorage.getItem(ONBOARDING_HIDDEN_KEY(ws.id))) return ''; } catch (e) { /* storage blocked */ }
  const steps = [
    { done: ws.memberCount >= 2, title: 'Invite your team',
      body: `Share the invite code <span class="font-mono font-bold text-indigo-700">${esc(ws.inviteCode)}</span> — teammates use <b>Join</b>.`,
      action: `<button type="button" onclick="copyToClipboard(${js(ws.inviteCode)}, 'Invite code copied')" class="px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-white border border-indigo-200 rounded-lg hover:bg-indigo-50">Copy</button>` },
    { done: store.tasks.length > 0, title: 'Create the first task', body: 'Every task gets a due date, one Responsible (R) and one Accountable (A).',
      action: `<button type="button" onclick="openTaskModal(null, 'todo')" class="px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-white border border-indigo-200 rounded-lg hover:bg-indigo-50">Create task</button>` },
    { done: store.tasks.some(t => t.raci.responsibleId !== store.user.id), title: 'Give a task to a teammate',
      body: 'Make a teammate Responsible (R) for one task so the board shows who does what.', action: '' }
  ];
  if (steps.every(st => st.done)) return '';
  const doneCount = steps.filter(st => st.done).length;
  return `
    <section id="onboarding" aria-labelledby="onboarding-title" class="mb-5 p-5 rounded-2xl border border-indigo-200 bg-indigo-50/60">
      <div class="flex items-start justify-between gap-3 mb-3">
        <div>
          <h2 id="onboarding-title" class="text-base font-bold text-slate-900">Get your team started</h2>
          <p class="text-xs text-slate-600">${doneCount} of 3 done</p>
        </div>
        <button type="button" onclick="hideOnboarding()" class="text-xs font-semibold text-slate-600 hover:text-slate-900">Hide</button>
      </div>
      <ol class="grid grid-cols-1 md:grid-cols-3 gap-3">
        ${steps.map((st, i) => `
          <li data-step="${i + 1}" data-done="${st.done}" class="p-3 rounded-xl bg-white border ${st.done ? 'border-emerald-200' : 'border-slate-200'} flex flex-col gap-2">
            <div class="flex items-center gap-2">
              <span class="w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center ${st.done ? 'bg-emerald-700 text-white' : 'bg-slate-200 text-slate-700'}" aria-hidden="true">${st.done ? '✓' : i + 1}</span>
              <span class="text-sm font-semibold ${st.done ? 'text-slate-500 line-through' : 'text-slate-900'}">${st.title}</span>
              <span class="sr-only">${st.done ? '(done)' : '(to do)'}</span>
            </div>
            <p class="text-xs text-slate-600">${st.body}</p>
            ${st.done || !st.action ? '' : `<div>${st.action}</div>`}
          </li>`).join('')}
      </ol>
    </section>`;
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

/** Phones: the columns are a sideways strip; chips above it jump to a column. */
function scrollToColumn(colId) {
  const el = document.getElementById(`col-${colId}`);
  if (el) el.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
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
          <p class="text-xs text-slate-500">${esc(store.workspace.currentSprint)} · ${done}/${store.tasks.length} tasks done · <span id="sync-label">Live</span></p>
        </div>
      </div>
      ${renderMyReminderBanner(readOnly)}
      ${renderOnboarding(readOnly)}

      <div class="bg-white rounded-2xl border border-slate-200 p-3.5 mb-4 md:mb-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <button type="button" onclick="ui.filtersOpen = !ui.filtersOpen; render();" aria-expanded="${!!ui.filtersOpen}" aria-controls="filter-panel" class="md:hidden inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 rounded-xl">${Icons.search} Filters${anyFilter ? ' · on' : ''}</button>
        <div id="filter-panel" class="${ui.filtersOpen ? 'flex' : 'hidden'} md:flex order-last md:order-none w-full md:w-auto flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div class="relative flex-1 min-w-[180px] max-w-xs">
            <span class="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500">${Icons.search}</span>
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
          <label for="sort-tasks" class="sr-only">Sort tasks</label>
          <select id="sort-tasks" onchange="ui.sort=this.value; saveUiPrefs(); render();" class="px-3 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-slate-50 font-medium text-slate-700 outline-none focus:ring-2 focus:ring-indigo-500">
            ${SORTS.map(o => `<option value="${o.id}" ${ui.sort === o.id ? 'selected' : ''}>Sort: ${o.label}</option>`).join('')}
          </select>
          ${anyFilter ? '<button type="button" onclick="filters=emptyFilters(); render();" class="text-xs font-semibold text-slate-500 hover:text-indigo-600 px-2">Clear</button>' : ''}
        </div>
        ${!readOnly ? `<button type="button" onclick="openTaskModal(null, 'todo')" class="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-sm shrink-0">${Icons.plus} New Task</button>` : ''}
      </div>

      <div id="column-chips" class="md:hidden flex gap-2 overflow-x-auto mb-3 pb-1" aria-label="Jump to column">
        ${COLUMNS.map(col => `<button type="button" onclick="scrollToColumn(${js(col.id)})" class="shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-700"><span class="w-2 h-2 rounded-full ${col.accent}" aria-hidden="true"></span>${col.label} <span class="text-slate-500">${filtered.filter(t => t.status === col.id).length}</span></button>`).join('')}
      </div>

      <div class="board-strip md:grid md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
        ${COLUMNS.map((col, colIdx) => {
          const colTasks = sortTasks(filtered.filter(t => t.status === col.id));
          const limit = wipLimit(col.id);
          const inCol = store.tasks.filter(t => t.status === col.id).length; // the limit counts every card, not just filtered ones
          const full = !!limit && inCol >= limit;
          return `
            <section id="col-${col.id}" data-full="${full}" class="kanban-col rounded-2xl border-2 p-3 flex flex-col gap-3 ${full ? 'bg-amber-50 border-amber-300' : 'bg-slate-100/80 border-slate-200/80'}" aria-label="${col.label}"
                ${readOnly ? '' : `ondragover="event.preventDefault(); this.classList.add('drag-over');"
                ondragleave="this.classList.remove('drag-over');"
                ondrop="event.preventDefault(); this.classList.remove('drag-over'); if (ui.draggedTaskId) { moveTask(ui.draggedTaskId, ${js(col.id)}); ui.draggedTaskId = null; }"`}>
              <div class="flex items-center justify-between px-1">
                <div class="flex items-center gap-2">
                  <span class="w-2.5 h-2.5 rounded-full ${col.accent}"></span>
                  <h3 class="text-sm font-bold text-slate-800">${col.label}</h3>
                  ${limit
                    ? `<span data-wip title="WIP limit: ${limit}${full ? ' — full' : ''}" class="px-2 py-0.5 rounded-full border text-xs font-bold ${full ? 'bg-amber-700 text-white border-amber-800' : 'bg-white border-slate-200 text-slate-600'}">${inCol}/${limit}</span>${full ? '<span class="text-[10px] font-bold uppercase text-amber-800">Full</span>' : ''}`
                    : `<span class="px-2 py-0.5 rounded-full bg-white border border-slate-200 text-xs font-bold text-slate-600">${colTasks.length}</span>`}
                </div>
                ${!readOnly ? `<button type="button" onclick="openTaskModal(null, ${js(col.id)})" aria-label="Add task to ${col.label}" class="p-1 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-white">${Icons.plus}</button>` : ''}
              </div>
              <div class="space-y-3 flex-1">
                ${colTasks.length === 0
                  ? `<div class="py-10 px-4 text-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-500">${anyFilter ? 'No matching tasks' : `No tasks in ${col.label}`}</div>`
                  : colTasks.map(t => renderTaskCard(t, colIdx, readOnly)).join('')}
              </div>
            </section>`;
        }).join('')}
      </div>
    </div>`;
}
