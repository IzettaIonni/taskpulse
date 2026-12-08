/**
 * TaskPulse — View: ics
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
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
