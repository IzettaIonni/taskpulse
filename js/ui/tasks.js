/**
 * TaskPulse — Task actions: view, move, create, edit, delete (with Undo).
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
// =========================================================================
// TASK ACTIONS
// =========================================================================
async function moveTask(taskId, newStatus, { undoable = true } = {}) {
  if (isReadOnly()) { showToast('Read-only: instructors cannot move tasks.', 'warning'); return; }
  const task = store.tasks.find(t => t.id === taskId);
  if (!task || task.status === newStatus) return;
  const blocked = wipBlock(newStatus);
  if (blocked) { showToast(blocked, 'warning'); render(); return; } // render() resets the phone column select
  const previous = task.status;
  task.status = newStatus;            // optimistic update
  render();
  try {
    const updated = await track(api.updateTask(store.wsId, taskId, { status: newStatus }));
    replaceTask(updated);
    showToast(`Moved to ${columnLabel(newStatus)}`, 'success', undoable
      ? { actionLabel: 'Undo', onAction: () => moveTask(taskId, previous, { undoable: false }) }
      : {});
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

/** What we send to re-create a deleted task: the same content, a new id. */
function taskContent(t) {
  return {
    title: t.title, description: t.description, status: t.status, priority: t.priority, dueDate: t.dueDate,
    raci: { responsibleId: t.raci.responsibleId, accountableId: t.raci.accountableId,
            consultedIds: [...t.raci.consultedIds], informedIds: [...t.raci.informedIds] }
  };
}

async function deleteTaskWithUndo(task, btn) {
  const content = taskContent(task);
  await withButton(btn, async () => {
    try {
      await track(api.deleteTask(store.wsId, task.id));
      store.tasks = store.tasks.filter(t => t.id !== task.id);
      closeModal();
      render();
      showToast('Task deleted', 'info', { actionLabel: 'Undo', onAction: () => restoreTask(content) });
    } catch (err) {
      handleError(err, { form: document.getElementById('task-modal-form') });
    }
  });
}

async function restoreTask(content) {
  try {
    const saved = await track(api.createTask(store.wsId, content));
    replaceTask(saved);
    showToast('Task restored', 'success');
  } catch (err) {
    handleError(err);
  }
  render();
}

function bindDeleteButton(task) {
  const btn = document.getElementById('btn-delete-task');
  if (btn && task) btn.addEventListener('click', () => deleteTaskWithUndo(task, btn));
}

/** Read-only view: what people need most of the time is to read a task, not to edit it. */
function openTaskView(taskId) {
  const task = store.tasks.find(t => t.id === taskId);
  if (!task || !store.workspace) return;
  const readOnly = isReadOnly();
  const ds = getDueStatus(task.dueDate, task.status);
  const prio = priorityOf(task.priority);
  const names = (ids) => ids.length ? ids.map(id => esc(memberName(id))).join(', ') : '<span class="text-slate-500">—</span>';
  const row = (label, value) => `
    <div class="grid grid-cols-[7.5rem_1fr] gap-3 py-2 border-b border-slate-100 last:border-0">
      <dt class="text-xs font-semibold text-slate-500">${label}</dt><dd class="text-sm text-slate-900">${value}</dd>
    </div>`;
  const when = (iso) => esc(new Date(iso).toLocaleString());
  openModal(`
    <div id="task-view" class="p-6 max-h-[90vh] overflow-y-auto custom-scroll">
      ${modalHeader(task.title, esc(store.workspace.name))}
      <div class="flex flex-wrap items-center gap-2 mb-4">
        <span class="px-2 py-0.5 rounded-md text-xs font-semibold bg-slate-100 text-slate-700">${esc(columnLabel(task.status))}</span>
        <span class="px-2 py-0.5 rounded-md text-xs font-bold uppercase ${prio.cls}">${esc(prio.label)}</span>
        <span class="text-xs font-medium ${ds.type === 'overdue' ? 'text-red-600 font-bold' : (ds.type === 'soon' ? 'text-amber-700' : 'text-slate-600')}">${esc(ds.type === 'normal' ? `Due ${task.dueDate}` : `${ds.label} · Due ${task.dueDate}`)}</span>
      </div>
      ${task.description
        ? `<p class="text-sm text-slate-700 whitespace-pre-line mb-4">${esc(task.description)}</p>`
        : '<p class="text-sm text-slate-500 italic mb-4">No description.</p>'}
      <dl class="rounded-xl border border-slate-200 px-4 mb-3">
        ${row('Responsible', esc(memberName(task.raci.responsibleId)))}
        ${row('Accountable', esc(memberName(task.raci.accountableId)))}
        ${row('Consulted', names(task.raci.consultedIds))}
        ${row('Informed', names(task.raci.informedIds))}
      </dl>
      <p class="text-[11px] text-slate-500 mb-4">Created ${when(task.createdAt)} · Updated ${when(task.updatedAt)}${task.completedAt ? ` · Completed ${when(task.completedAt)}` : ''}</p>
      <div class="flex items-center justify-between pt-3 border-t border-slate-200">
        ${readOnly ? '<div></div>' : `<button type="button" id="btn-delete-task" class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-xl transition">${Icons.trash} Delete</button>`}
        <div class="flex items-center gap-2">
          <button type="button" onclick="closeModal()" class="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl">Close</button>
          ${readOnly ? '' : `<button type="button" onclick="openTaskModal(${js(task.id)})" class="${primaryBtnCls} inline-flex items-center gap-1.5">${Icons.edit} Edit</button>`}
        </div>
      </div>
    </div>`);
  bindDeleteButton(task);
  writeTaskHash(task.id);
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

        ${existing ? `<p class="text-[11px] text-slate-500">Created ${esc(new Date(existing.createdAt).toLocaleString())} · Updated ${esc(new Date(existing.updatedAt).toLocaleString())}${existing.completedAt ? ` · Completed ${esc(new Date(existing.completedAt).toLocaleString())}` : ''}</p>` : ''}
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

  bindDeleteButton(existing);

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
