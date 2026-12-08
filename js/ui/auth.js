/**
 * TaskPulse — Sign-in, registration, sign-out and profile actions.
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
// =========================================================================
// AUTH ACTIONS
// =========================================================================
async function handleAuthSubmit(e) {
  e.preventDefault();
  const f = e.target;
  const isLogin = ui.authMode === 'login';
  const val = (name) => (formControl(f, name) ? formControl(f, name).value : '');
  const email = val('email').trim();
  const password = val('password');

  const rules = [];
  if (!isLogin) rules.push(['fullName', lenBetween(val('fullName'), 2, 80), 'Enter your full name (2–80 characters).']);
  rules.push(['email', email.length > 0, 'Enter your email.']);
  rules.push(['email', EMAIL_RE.test(email), 'This doesn’t look like an email address (name@university.kz).']);
  rules.push(['password', password.length > 0, 'Enter your password.']);
  if (!isLogin) rules.push(['password', password.length >= 8, `Password is too short: ${password.length}/8 characters.`]);
  if (!validateForm(f, rules)) return;

  await withButton(f.querySelector('button[type="submit"]'), async () => {
    try {
      const session = isLogin
        ? await track(api.login({ email, password }))
        : await track(api.register({ fullName: val('fullName').trim(), email, password, accountRole: val('accountRole') }));
      store.user = session.user;
      ui.tab = session.user.accountRole === 'instructor' ? 'teams' : 'board';
      showToast(`Welcome, ${session.user.fullName}!`, 'success');
      await loadWorkspaces(pendingRoute ? pendingRoute.wsId : ui.wsId);
      await applyPendingRoute();
    } catch (err) {
      handleError(err, { form: f });
      if (err && err.code === 'INVALID_CREDENTIALS') {
        // Common practice: keep the email, clear the password and put the cursor there.
        const pass = formControl(f, 'password');
        pass.value = '';
        pass.focus();
      }
    }
  });
  if (store.user) render(); // on failure keep the form and its error message on screen
}

// ---- Password reset (contract v1.2) ----
function showForgotPassword() {
  ui.authMode = 'forgot';
  ui.resetSentTo = null;
  render();
  const input = document.getElementById('fp-email');
  if (input) input.focus();
}

function leavePasswordReset(mode) {
  ui.resetToken = null;
  ui.resetSentTo = null;
  ui.authMode = mode;
  if (/^#\/reset\//.test(location.hash)) clearHash();
  render();
}

async function handleForgotSubmit(e) {
  e.preventDefault();
  const f = e.target;
  const email = formControl(f, 'email').value.trim();
  if (!validateForm(f, [
    ['email', email.length > 0, 'Enter your email.'],
    ['email', EMAIL_RE.test(email), 'This doesn’t look like an email address (name@university.kz).']
  ])) return;
  await withButton(f.querySelector('button[type="submit"]'), async () => {
    try {
      await track(api.requestPasswordReset({ email }));
      ui.resetSentTo = email;
      render();
    } catch (err) {
      handleError(err, { form: f });
    }
  });
}

async function handleResetSubmit(e) {
  e.preventDefault();
  const f = e.target;
  const password = formControl(f, 'password').value;
  const confirm = formControl(f, 'confirm').value;
  if (!validateForm(f, [
    ['password', password.length >= 8, `Password is too short: ${password.length}/8 characters.`],
    ['confirm', confirm === password, 'The two passwords don’t match.']
  ])) return;
  await withButton(f.querySelector('button[type="submit"]'), async () => {
    try {
      await track(api.confirmPasswordReset({ token: ui.resetToken, newPassword: password }));
    } catch (err) {
      handleError(err, { form: f });
      return;
    }
    // Every session of the account is revoked by the server; drop ours too.
    if (store.user || api.hasSession()) { try { await api.logout(); } catch (err) { /* token already revoked */ } }
    clearSession();
    ui.resetToken = null;
    ui.authMode = 'login';
    clearHash();
    showToast('Password changed. Sign in with your new password.', 'success');
    render();
  });
}

async function demoLogin(email) {
  try {
    const session = await track(api.login({ email, password: api.demoPassword }));
    store.user = session.user;
    ui.tab = session.user.accountRole === 'instructor' ? 'teams' : 'board';
    await loadWorkspaces(pendingRoute ? pendingRoute.wsId : ui.wsId);
    await applyPendingRoute();
    showToast(`Signed in as ${session.user.fullName}`, 'info');
  } catch (e) {
    handleError(e);
  }
  render();
}

async function signOut() {
  ui.menuOpen = false;
  try { await track(api.logout()); } catch (e) { /* token is cleared anyway */ }
  clearSession();
  filters = emptyFilters();
  clearHash();
  showToast('Signed out', 'info');
  render();
}

/** Browser-notification switch shown in the profile (state comes from the browser, not the API). */
function desktopReminderControl() {
  const state = desktopReminderState();
  const line = (text, cls = 'text-slate-600') => `<p class="text-xs ${cls}">${text}</p>`;
  if (state === 'unsupported') return line('Desktop notifications are not supported in this browser.', 'text-slate-500');
  if (state === 'granted') return line(`${Icons.check.replace('w-4 h-4', 'w-3.5 h-3.5 inline -mt-0.5 text-emerald-600')} <span class="font-semibold">Desktop reminders are on</span> while TaskPulse is open.`);
  if (state === 'denied') return line('Desktop notifications are blocked. Allow them for this site in your browser settings.', 'text-amber-700 font-medium');
  return `
    <div class="flex flex-wrap items-center justify-between gap-2">
      ${line('Also show a desktop notification while TaskPulse is open.')}
      <button type="button" onclick="enableDesktopReminders().then(() => { const c = document.getElementById('desktop-reminder-control'); if (c) c.innerHTML = desktopReminderControl(); })" class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-indigo-700 bg-white border border-indigo-200 rounded-lg hover:bg-indigo-50">${Icons.bell.replace('w-5 h-5', 'w-3.5 h-3.5')} Enable</button>
    </div>`;
}

function openProfileModal() {
  ui.menuOpen = false;
  const u = store.user;
  const ws = store.workspace;
  const canEditRole = ws && !isReadOnly();
  openModal(`
    <div class="p-6">
      ${modalHeader('My Profile', esc(u.email))}
      <form id="profile-form" class="space-y-4">
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1" for="pf-name">Full name *</label>
          <input id="pf-name" name="fullName" required minlength="2" maxlength="80" value="${esc(u.fullName)}" class="${inputCls}" />
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <div class="block text-xs font-semibold text-slate-700 mb-1">Account type</div>
            <div class="px-3.5 py-2.5 text-sm rounded-xl bg-slate-50 border border-slate-200 capitalize">${esc(u.accountRole)}</div>
          </div>
          ${canEditRole ? `
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1" for="pf-role">My role in “${esc(ws.name)}”</label>
              <select id="pf-role" name="projectRole" class="${selectCls}">
                ${PROJECT_ROLES.map(r => `<option value="${r.id}" ${r.id === ws.myMembership.projectRole ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}
              </select>
            </div>` : ''}
        </div>
        ${u.accountRole === 'student' ? `
          <fieldset class="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <legend class="text-xs font-bold uppercase tracking-wider text-slate-700 px-1">Deadline reminders</legend>
            <label class="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" name="emailReminders" ${u.emailReminders !== false ? 'checked' : ''} class="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500" />
              <span class="text-sm text-slate-700"><span class="font-semibold">Email me</span> 24 hours before a task where I am Responsible (R) is due.</span>
            </label>
            <div id="desktop-reminder-control">${desktopReminderControl()}</div>
          </fieldset>` : ''}
        ${errorBox()}
        ${modalFooter('Save Profile')}
      </form>
    </div>
  `);
  document.getElementById('profile-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const fullName = formControl(f, 'fullName').value.trim();
    if (!validateForm(f, [['fullName', lenBetween(fullName, 2, 80), 'Enter your full name (2–80 characters).']])) return;
    await withButton(f.querySelector('button[type="submit"]'), async () => {
      try {
        const jobs = [];
        const mePatch = {};
        if (fullName !== u.fullName) mePatch.fullName = fullName;
        const emailBox = formControl(f, 'emailReminders');
        if (emailBox && emailBox.checked !== (u.emailReminders !== false)) mePatch.emailReminders = emailBox.checked;
        if (Object.keys(mePatch).length) jobs.push(api.updateMe(mePatch));
        if (canEditRole && formControl(f, 'projectRole').value !== ws.myMembership.projectRole) jobs.push(api.updateMyMembership(ws.id, { projectRole: formControl(f, 'projectRole').value }));
        if (jobs.length === 0) { closeModal(); return; }
        await track(Promise.all(jobs));
        store.user = await track(api.getMe());
        closeModal();
        showToast('Profile updated', 'success');
        if (ws) await loadWorkspace(ws.id);
      } catch (err) {
        handleError(err, { form: f });
      }
    });
  });
}
