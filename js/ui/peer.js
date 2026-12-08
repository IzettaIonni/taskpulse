/**
 * TaskPulse — Peer-review actions.
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
// =========================================================================
// PEER REVIEW ACTIONS
// =========================================================================
const PEER_CRITERIA = [
  { key: 'technical', label: 'Technical delivery', desc: 'Quality and completion of own tasks' },
  { key: 'communication', label: 'Communication', desc: 'Responsiveness and clarity' },
  { key: 'reliability', label: 'Reliability', desc: 'Meets deadlines and RACI commitments' }
];
const newDraft = () => ({ technical: 4, communication: 4, reliability: 4, comment: '' });

function setPeerRating(revieweeId, criterion, value) {
  if (isReadOnly()) return;
  ui.peerDrafts[revieweeId] = ui.peerDrafts[revieweeId] || newDraft();
  ui.peerDrafts[revieweeId][criterion] = value;
  render();
}
function updatePeerComment(revieweeId, text) {
  ui.peerDrafts[revieweeId] = ui.peerDrafts[revieweeId] || newDraft();
  ui.peerDrafts[revieweeId].comment = text;
}

async function submitPeerReview(revieweeId, btn) {
  if (isReadOnly()) return;
  const draft = ui.peerDrafts[revieweeId] || newDraft();
  await withButton(btn, async () => {
    try {
      await track(api.submitPeerReview(store.wsId, {
        revieweeId,
        technical: draft.technical,
        communication: draft.communication,
        reliability: draft.reliability,
        comment: (draft.comment || '').trim()
      }));
      delete ui.peerDrafts[revieweeId];
      await refreshReviews();
      showToast('Review submitted anonymously', 'success');
    } catch (err) {
      handleError(err);
      // A teammate may have started a new sprint meanwhile: reload to show the fresh state.
      if (err && err.code === 'SPRINT_CLOSED') { ui.reviewSprint = null; await loadWorkspace(store.wsId); return; }
    }
  });
  render();
}
