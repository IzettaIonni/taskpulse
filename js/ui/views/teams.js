/**
 * TaskPulse — View: teams
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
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
