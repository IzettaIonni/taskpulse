/**
 * TaskPulse — View: auth
 * Classic script (no modules) so index.html also works from file://; load order is set in index.html.
 */
// =========================================================================
// RENDER: AUTH
// =========================================================================
/** "Forgot password?" (ask for a link) and the page the emailed link opens (#/reset/<token>). Contract v1.2. */
function renderPasswordPanel(mode) {
  const back = `<button type="button" onclick="leavePasswordReset('login')" class="font-semibold text-indigo-700 hover:underline">Back to sign in</button>`;
  if (mode === 'reset') {
    return `
      <h2 class="text-xl font-bold text-slate-900 mb-1">Choose a new password</h2>
      <p class="text-xs text-slate-600 mb-5">You will be signed out on every device and can sign in with the new password right away.</p>
      <form id="reset-form" class="space-y-4" novalidate>
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1" for="rp-pass">New password</label>
          <input id="rp-pass" type="password" name="password" required minlength="8" maxlength="128" autocomplete="new-password" class="${inputCls}" />
          <p class="text-[11px] text-slate-500 mt-1">At least 8 characters.</p>
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1" for="rp-pass2">Repeat the new password</label>
          <input id="rp-pass2" type="password" name="confirm" required autocomplete="new-password" class="${inputCls}" />
        </div>
        ${errorBox()}
        <button type="submit" class="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm rounded-xl shadow-sm">Set new password</button>
        <p class="text-xs text-slate-600 text-center"><button type="button" onclick="leavePasswordReset('forgot')" class="font-semibold text-indigo-700 hover:underline">Ask for a new link</button> · ${back}</p>
      </form>`;
  }
  if (ui.resetSentTo) {
    const demoLink = api.mode === 'mock' && api.lastResetLink;
    return `
      <h2 class="text-xl font-bold text-slate-900 mb-4">Check your email</h2>
      <div id="reset-sent" role="status" class="p-4 rounded-xl bg-indigo-50 border border-indigo-200 text-sm text-slate-800">
        If an account exists for <b>${esc(ui.resetSentTo)}</b>, we have sent it a link to choose a new password.
        The link works once, for 60 minutes. Nothing arrived? Check the spam folder or ask again in a few minutes.
      </div>
      ${api.mode === 'mock' ? `<p class="mt-4 text-[11px] text-slate-500">Demo mode: no email is sent.${demoLink ? ` <a href="${esc(demoLink)}" class="font-semibold text-indigo-700 hover:underline">Open the reset link</a>` : ''}</p>` : ''}
      <p class="mt-5 text-xs text-slate-600">${back}</p>`;
  }
  return `
    <h2 class="text-xl font-bold text-slate-900 mb-1">Reset your password</h2>
    <p class="text-xs text-slate-600 mb-5">Enter the email you registered with and we will send you a link to choose a new password.</p>
    <form id="forgot-form" class="space-y-4" novalidate>
      <div>
        <label class="block text-xs font-semibold text-slate-700 mb-1" for="fp-email">University email</label>
        <input id="fp-email" type="email" name="email" required autocomplete="email" class="${inputCls}" />
      </div>
      ${errorBox()}
      <button type="submit" class="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm rounded-xl shadow-sm">Send reset link</button>
      <p class="text-xs text-slate-600 text-center">${back}</p>
    </form>`;
}

function renderAuthScreen() {
  const mode = ui.resetToken ? 'reset' : ui.authMode;
  const isLogin = mode === 'login';
  // A demo server lists its shared accounts (GET /demo); asked once, the screen re-renders when they arrive.
  if (api.loadDemo && !api.demoRequested) { api.demoRequested = true; api.loadDemo().then(list => { if (list.length) render(); }); }
  const demo = api.demoAccounts || [];
  return `
    <div class="min-h-screen bg-gradient-to-br from-navy-900 via-indigo-950 to-slate-900 flex items-center justify-center p-4">
      <div class="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-white rounded-3xl shadow-2xl overflow-hidden">
        <div class="lg:col-span-5 bg-gradient-to-br from-indigo-600 to-navy-900 p-8 text-white flex flex-col justify-between">
          <div>
            <div class="inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full bg-white/10 border border-white/15 text-xs font-semibold mb-6">${Icons.logo}<span>PjM 101 · Group 11</span></div>
            <h1 class="text-3xl font-extrabold tracking-tight">TaskPulse</h1>
            <p class="text-indigo-200 text-sm mt-2 leading-relaxed">A lightweight workspace for university group projects: a Kanban board with RACI roles, deadlines and end-of-sprint peer reviews.</p>
            <ul class="mt-6 space-y-2.5 text-xs text-indigo-100">
              <li class="flex items-center gap-2"><span class="text-emerald-400">${Icons.check}</span> One Responsible and one Accountable per task</li>
              <li class="flex items-center gap-2"><span class="text-emerald-400">${Icons.check}</span> Overdue and next-24h deadline highlights</li>
              <li class="flex items-center gap-2"><span class="text-emerald-400">${Icons.check}</span> Read-only access for instructors</li>
            </ul>
          </div>
        </div>
        <div class="lg:col-span-7 p-8">
          ${mode === 'forgot' || mode === 'reset' ? renderPasswordPanel(mode) : `
          <div class="flex items-center justify-between mb-6 gap-3">
            <h2 class="text-xl font-bold text-slate-900">${isLogin ? 'Sign in' : 'Create account'}</h2>
            <div class="inline-flex p-1 rounded-xl bg-slate-100 text-xs font-semibold" role="group" aria-label="Sign in or create an account">
              <button type="button" aria-pressed="${isLogin}" onclick="ui.authMode='login'; render();" class="px-3 py-1.5 rounded-lg ${isLogin ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-700'}">Sign In</button>
              <button type="button" aria-pressed="${!isLogin}" onclick="ui.authMode='register'; render();" class="px-3 py-1.5 rounded-lg ${!isLogin ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-700'}">Register</button>
            </div>
          </div>
          <form id="auth-form" class="space-y-4" novalidate>
            ${!isLogin ? `
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1" for="au-name">Full name</label>
                <input id="au-name" name="fullName" required minlength="2" maxlength="80" autocomplete="name" class="${inputCls}" />
              </div>` : ''}
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1" for="au-email">University email</label>
              <input id="au-email" type="email" name="email" required autocomplete="email" class="${inputCls}" />
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-700 mb-1" for="au-pass">Password</label>
              <input id="au-pass" type="password" name="password" required ${!isLogin ? 'minlength="8"' : ''} autocomplete="${isLogin ? 'current-password' : 'new-password'}" class="${inputCls}" />
              ${!isLogin ? '<p class="text-[11px] text-slate-500 mt-1">At least 8 characters.</p>' : '<div class="text-right mt-1.5"><button type="button" onclick="showForgotPassword()" class="text-xs font-semibold text-indigo-700 hover:underline">Forgot password?</button></div>'}
            </div>
            ${!isLogin ? `
              <div>
                <label class="block text-xs font-semibold text-slate-700 mb-1" for="au-role">I am a</label>
                <select id="au-role" name="accountRole" class="${selectCls}">
                  <option value="student">Student</option>
                  <option value="instructor">Instructor / TA (read-only)</option>
                </select>
              </div>` : ''}
            ${errorBox()}
            <button type="submit" class="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm rounded-xl shadow-sm">${isLogin ? 'Sign In' : 'Create Account'}</button>
          </form>
          ${demo.length ? `
            <div id="demo-accounts" class="mt-6 pt-6 border-t border-slate-200">
              <div class="text-sm font-bold text-slate-900 mb-1">Try the demo — no registration</div>
              <p class="text-[11px] text-slate-500 mb-3">${api.mode === 'mock'
                ? 'Sample data stored in this browser only.'
                : 'Two sample teams shared by every visitor: feel free to change things, the data is restored every night.'} Password: <span class="font-mono">${esc(api.demoPassword)}</span></p>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                ${demo.map(d => `
                  <button type="button" onclick="demoLogin(${js(d.email)})" class="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/50 text-left transition">
                    <div class="w-9 h-9 rounded-full ${avatarColor(d.email)} text-white text-xs font-bold flex items-center justify-center shrink-0">${getInitials(d.fullName)}</div>
                    <div class="min-w-0">
                      <div class="text-xs font-bold text-slate-900 truncate">${esc(d.fullName)}</div>
                      <div class="text-[11px] text-slate-500 truncate">${esc(d.role)}</div>
                    </div>
                  </button>`).join('')}
              </div>
            </div>` : ''}`}
        </div>
      </div>
    </div>`;
}
