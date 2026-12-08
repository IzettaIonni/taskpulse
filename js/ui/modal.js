/**
 * TaskPulse — Modal dialog and shared form markup.
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
// =========================================================================
// MODAL + SHARED MARKUP
// =========================================================================
const inputCls = 'w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none';
const selectCls = 'w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl bg-white focus:ring-2 focus:ring-indigo-500 outline-none';
const primaryBtnCls = 'px-5 py-2 text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl shadow-sm';

function modalHeader(title, subtitle) {
  return `
    <div class="flex items-start justify-between gap-3 mb-4">
      <div>
        <h3 id="modal-title" class="text-lg font-bold text-slate-900">${esc(title)}</h3>
        ${subtitle ? `<p class="text-xs text-slate-500 mt-0.5">${subtitle}</p>` : ''}
      </div>
      <button type="button" onclick="closeModal()" aria-label="Close" class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600">${Icons.close}</button>
    </div>`;
}
function modalFooter(submitLabel) {
  return `
    <div class="flex justify-end gap-2 pt-2">
      <button type="button" onclick="closeModal()" class="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl">Cancel</button>
      <button type="submit" class="${primaryBtnCls}">${esc(submitLabel)}</button>
    </div>`;
}

function openModal(innerHtml) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div id="modal-backdrop" class="fixed inset-0 z-40 bg-slate-900/50 flex items-center justify-center p-4 animate-fade-in">
      <div role="dialog" aria-modal="true" aria-labelledby="modal-title" class="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl overflow-hidden" onclick="event.stopPropagation()">
        ${innerHtml}
      </div>
    </div>`;
  document.getElementById('modal-backdrop').addEventListener('click', closeModal);
  // Our own, consistent validation UI replaces the browser's native tooltips.
  root.querySelectorAll('form').forEach(form => { form.noValidate = true; bindLiveValidation(form); });
  const first = root.querySelector('input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])');
  if (first) first.focus();
}
function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}

function openResetConfirmModal() {
  ui.menuOpen = false;
  render();
  openModal(`
    <div class="p-6">
      ${modalHeader('Reset demo data?', 'Mock backend only')}
      <p class="text-sm text-slate-600 mb-5">All accounts, workspaces and tasks stored in <b>this browser</b> are deleted and the sample workspace is restored. You will be signed out.</p>
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 rounded-xl">Cancel</button>
        <button type="button" onclick="confirmResetDemoData()" class="px-4 py-2 text-sm font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-sm">Reset</button>
      </div>
    </div>`);
}
function confirmResetDemoData() {
  if (typeof api.resetData !== 'function') return;
  api.resetData();
  clearSession();
  filters = emptyFilters();
  closeModal();
  showToast('Demo data restored', 'success');
  render();
}
