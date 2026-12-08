/**
 * TaskPulse — View: peer
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
// =========================================================================
// RENDER: PEER REVIEW
// =========================================================================
/** Sprint switcher for review views; past sprints are read-only. */
function renderSprintPicker() {
  const ws = store.workspace;
  const list = ws.sprints && ws.sprints.length ? ws.sprints : [ws.currentSprint];
  const shown = viewedSprint();
  if (list.length <= 1) return `<span class="inline-flex px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-xs font-bold">${esc(shown)}</span>`;
  return `
    <label class="inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
      <span>Sprint</span>
      <select onchange="selectReviewSprint(this.value)" class="px-2.5 py-1 text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 rounded-full outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer">
        ${list.slice().reverse().map(s => `<option value="${esc(s)}" ${s === shown ? 'selected' : ''}>${esc(s)} — ${s === ws.currentSprint ? 'current' : 'closed'}</option>`).join('')}
      </select>
    </label>`;
}

function renderPeerReviewView() {
  const readOnly = isReadOnly();
  const sprint = viewedSprint();
  const closed = isViewingClosedSprint();
  const teammates = seatMembers().filter(m => m.userId !== store.user.id);
  const stats = computeMemberStats();
  const submitted = store.myReviews.length;

  const formFor = (tm) => {
    const review = store.myReviews.find(r => r.revieweeId === tm.userId);
    const draft = ui.peerDrafts[tm.userId] || newDraft();
    if (closed && !review) {
      return `
        <div class="self-start bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-11 h-11 rounded-full ${avatarColor(tm.userId)} text-white text-sm font-bold flex items-center justify-center shrink-0">${getInitials(tm.fullName)}</div>
            <div class="min-w-0"><h3 class="text-base font-bold text-slate-900 truncate">${esc(tm.fullName)}</h3><p class="text-xs text-slate-500">${esc(roleLabel(tm))}</p></div>
          </div>
          <span class="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-xs font-semibold">Not reviewed · closed</span>
        </div>`;
    }
    return `
      <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
        <div class="flex items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-11 h-11 rounded-full ${avatarColor(tm.userId)} text-white text-sm font-bold flex items-center justify-center shrink-0">${getInitials(tm.fullName)}</div>
            <div class="min-w-0">
              <h3 class="text-base font-bold text-slate-900 truncate">${esc(tm.fullName)}</h3>
              <p class="text-xs text-slate-500">${esc(roleLabel(tm))}</p>
            </div>
          </div>
          ${review
            ? `<span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">${Icons.check} Submitted</span>`
            : '<span class="px-2.5 py-1 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-xs font-semibold">Pending</span>'}
        </div>
        ${review ? `
          <div class="pt-4 space-y-3">
            <div class="grid grid-cols-3 gap-2 text-center">
              ${PEER_CRITERIA.map(c => `
                <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div class="text-[10px] font-semibold uppercase text-slate-500">${c.label.split(' ')[0]}</div>
                  <div class="text-base font-extrabold text-indigo-700 mt-0.5">${review[c.key]} / 5</div>
                </div>`).join('')}
            </div>
            ${review.comment ? `<div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 italic">“${esc(review.comment)}”</div>` : ''}
            <p class="text-[11px] text-slate-400 flex items-center gap-1">${Icons.lock} Reviews cannot be changed. One review per teammate per sprint.</p>
          </div>
        ` : `
          <div class="py-4 space-y-4">
            ${PEER_CRITERIA.map(c => `
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div class="text-xs font-bold text-slate-800">${c.label}</div>
                  <div class="text-[11px] text-slate-500">${c.desc}</div>
                </div>
                <div class="flex items-center gap-0.5" role="radiogroup" aria-label="${c.label} for ${esc(tm.fullName)}">
                  ${[1, 2, 3, 4, 5].map(val => `
                    <button type="button" role="radio" aria-checked="${val === draft[c.key]}" aria-label="${val} of 5" onclick="setPeerRating(${js(tm.userId)}, ${js(c.key)}, ${val})" class="p-1 rounded-lg hover:bg-amber-50">${Icons.star(val <= draft[c.key])}</button>`).join('')}
                  <span class="ml-1.5 text-xs font-bold text-slate-700 w-7 text-right">${draft[c.key]}/5</span>
                </div>
              </div>`).join('')}
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1" for="pc-${esc(tm.userId)}">Feedback (anonymous)</label>
              <textarea id="pc-${esc(tm.userId)}" rows="2" maxlength="1000" oninput="updatePeerComment(${js(tm.userId)}, this.value)" placeholder="A specific strength and one suggestion for next sprint" class="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none">${esc(draft.comment)}</textarea>
            </div>
          </div>
          <div class="pt-3 border-t border-slate-100 flex justify-end">
            <button type="button" onclick="submitPeerReview(${js(tm.userId)}, this)" class="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-sm">${Icons.check} Submit review</button>
          </div>
        `}
      </div>`;
  };

  return `
    <div class="space-y-6 animate-fade-in">
      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
        <div>
          <div class="mb-2">${renderSprintPicker()}</div>
          <h2 class="text-xl font-extrabold text-slate-900">Peer Review</h2>
          <p class="text-sm text-slate-500 mt-1 max-w-2xl">Rate each teammate on three criteria (1–5) at the end of the sprint. Self-review is blocked. Your name is never shown next to your ratings.</p>
        </div>
        <div class="px-4 py-3 rounded-xl bg-slate-50 border border-slate-200 text-right">
          <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Your progress</div>
          <div class="text-lg font-extrabold text-indigo-700">${readOnly ? 'Read-only' : `${submitted} / ${teammates.length} submitted`}</div>
        </div>
      </div>

      ${closed ? `
        <div class="p-4 rounded-2xl bg-slate-100 border border-slate-200 text-sm text-slate-700 font-medium flex flex-wrap items-center justify-between gap-2.5">
          <span class="flex items-center gap-2">${Icons.lock} ${esc(sprint)} is closed. You are viewing its results; new reviews go to ${esc(store.workspace.currentSprint)}.</span>
          <button type="button" onclick="selectReviewSprint(${js(store.workspace.currentSprint)})" class="px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-white border border-indigo-200 rounded-lg hover:bg-indigo-50">Go to ${esc(store.workspace.currentSprint)}</button>
        </div>` : ''}

      ${readOnly
        ? `<div class="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-900 font-medium flex items-center gap-2.5">${Icons.lock} Observers cannot submit reviews. Aggregates and anonymous comments are in the Instructor View.</div>`
        : (teammates.length === 0
          ? `<div class="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">No teammates yet. Share invite code <span class="font-mono font-bold text-indigo-700">${esc(store.workspace.inviteCode)}</span>.</div>`
          : `<div class="grid grid-cols-1 lg:grid-cols-2 gap-5">${teammates.map(formFor).join('')}</div>`)}

      <div class="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
        <h3 class="text-base font-bold text-slate-900 mb-1">Team averages · ${esc(sprint)}</h3>
        <p class="text-xs text-slate-500 mb-4">Anonymous aggregates. Reviewer identities are never shown.</p>
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          ${stats.map(s => `
            <div class="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div class="flex items-center justify-between mb-2 gap-2">
                <span class="text-sm font-bold text-slate-900 truncate">${esc(s.member.fullName)}</span>
                <span class="text-xs font-extrabold text-indigo-700 shrink-0">${s.peerAvg != null ? `${s.peerAvg} / 5` : 'No reviews'}</span>
              </div>
              <div class="w-full h-2 rounded-full bg-slate-200 overflow-hidden mb-2"><div class="h-full bg-amber-400 rounded-full" style="width:${s.peerAvg != null ? (s.peerAvg / 5) * 100 : 0}%"></div></div>
              <div class="text-[11px] text-slate-500">${s.reviewCount} review(s) received</div>
            </div>`).join('')}
        </div>
      </div>
    </div>`;
}
