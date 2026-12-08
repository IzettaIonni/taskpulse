/**
 * TaskPulse — View: instructor
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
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
                    <td class="py-2.5 pr-2"><div class="flex items-center gap-2"><div class="w-7 h-7 rounded-full ${avatarColor(s.member.userId)} text-white text-[10px] font-bold flex items-center justify-center shrink-0">${getInitials(s.member.fullName)}</div><span class="font-semibold text-slate-900">${esc(s.member.fullName)}</span><span class="text-slate-500">${esc(roleLabel(s.member))}</span></div></td>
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
                      ${received.length === 0 ? '<p class="text-xs text-slate-500 italic">No feedback yet.</p>' : received.map(c => `
                        <div class="p-2.5 rounded-lg bg-white border border-slate-200 text-xs text-slate-700">
                          ${c.comment ? `<p class="italic">“${esc(c.comment)}”</p>` : '<p class="text-slate-500 italic">No comment</p>'}
                          <div class="text-[10px] text-slate-500 mt-1.5">Tech ${c.technical}/5 · Comm ${c.communication}/5 · Rel ${c.reliability}/5</div>
                        </div>`).join('')}
                    </div>`;
                }).join('')}
              </div>`)}
      </div>
    </div>`;
}
