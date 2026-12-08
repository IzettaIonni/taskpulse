/**
 * MockApi — in-browser reference backend.
 *
 * Implements exactly the same interface as HttpApi and enforces the business rules of
 * docs/API_CONTRACT.md §3, so the UI behaves the same against the real server.
 * Storage: localStorage of THIS browser only (no sharing between devices/users).
 * Passwords are stored in plain text — acceptable ONLY for a local mock, never for a real backend.
 */
(function () {
  const DB_KEY = 'taskpulse.mockdb.v2';
  const MAX_MEMBERS = 6;
  const PROJECT_ROLES = ['PM', 'DEV', 'UX', 'QA', 'OTHER'];
  const STATUSES = ['todo', 'in_progress', 'review', 'done'];
  const PRIORITIES = ['low', 'medium', 'high', 'critical'];
  const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const DEMO_PASSWORD = 'demo1234';

  const tokenStore = window.TaskPulseTokenStore;
  const ApiError = window.ApiError;

  // ---------- helpers ----------
  const nowIso = () => new Date().toISOString();
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const isStr = (v) => typeof v === 'string';
  const trim = (v) => (isStr(v) ? v.trim() : v);

  function relDate(offsetDays) {
    const d = new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + offsetDays);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function isValidDate(s) {
    if (!isStr(s) || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
  }

  const err = {
    validation: (details, message) => new ApiError(422, 'VALIDATION_ERROR', message || Object.values(details)[0] || 'Invalid input', details),
    unauthorized: () => new ApiError(401, 'UNAUTHORIZED', 'Your session has expired. Please sign in again.'),
    invalidCredentials: () => new ApiError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.'),
    forbidden: (msg) => new ApiError(403, 'FORBIDDEN', msg || 'You are not allowed to do this.'),
    readOnly: () => new ApiError(403, 'READ_ONLY_OBSERVER', 'Instructors have read-only access to team workspaces.'),
    notFound: (what) => new ApiError(404, 'NOT_FOUND', `${what || 'Resource'} not found.`),
    conflict: (code, msg) => new ApiError(409, code, msg)
  };

  function throwIfErrors(details) {
    if (Object.keys(details).length > 0) throw err.validation(details);
  }

  // ---------- seed (clearly labelled sample data, based on the Charter plan) ----------
  function createSeed() {
    const t = nowIso();
    const users = [
      { id: 'u_demo_pm', fullName: 'Demo PM', email: 'pm@demo.test', accountRole: 'student' },
      { id: 'u_demo_dev', fullName: 'Demo Developer', email: 'dev@demo.test', accountRole: 'student' },
      { id: 'u_demo_ux', fullName: 'Demo Designer', email: 'ux@demo.test', accountRole: 'student' },
      { id: 'u_demo_qa', fullName: 'Demo QA', email: 'qa@demo.test', accountRole: 'student' },
      { id: 'u_demo_inst', fullName: 'Demo Instructor', email: 'instructor@demo.test', accountRole: 'instructor' }
    ].map(u => ({ ...u, password: DEMO_PASSWORD, createdAt: t }));

    const ws = {
      id: 'ws_demo',
      name: 'TaskPulse Demo (sample data)',
      courseCode: 'PjM 101',
      inviteCode: 'TP-DEMO',
      currentSprint: 'Sprint 1',
      ownerId: 'u_demo_pm',
      createdAt: t
    };

    const memberships = [
      ['u_demo_pm', 'owner', 'PM'],
      ['u_demo_dev', 'member', 'DEV'],
      ['u_demo_ux', 'member', 'UX'],
      ['u_demo_qa', 'member', 'QA'],
      ['u_demo_inst', 'observer', null]
    ].map(([userId, memberRole, projectRole]) => ({ workspaceId: ws.id, userId, memberRole, projectRole, joinedAt: t }));

    const raci = (r, a, c = [], i = []) => ({ responsibleId: r, accountableId: a, consultedIds: c, informedIds: i });
    const task = (id, title, description, status, priority, due, r) => ({
      id, workspaceId: ws.id, title, description, status, priority, dueDate: relDate(due), raci: r,
      createdBy: 'u_demo_pm', createdAt: t, updatedAt: t, completedAt: status === 'done' ? t : null
    });

    const tasks = [
      task('t_demo_1', 'Approve Project Charter and MVP scope', 'Sample task. Charter, Must/Should list and RACI approved with the sponsor.', 'done', 'high', -20, raci('u_demo_pm', 'u_demo_pm', ['u_demo_dev', 'u_demo_ux', 'u_demo_qa'])),
      task('t_demo_2', 'Write user stories and acceptance criteria for Must features', 'Sample task. Given/When/Then criteria for the 5 Must features.', 'done', 'high', -14, raci('u_demo_qa', 'u_demo_pm', ['u_demo_dev'])),
      task('t_demo_3', 'Implement sign-up, sign-in and user profile', 'Sample task. Must feature: User Auth & Profiles.', 'done', 'critical', -6, raci('u_demo_dev', 'u_demo_dev', ['u_demo_ux'], ['u_demo_pm'])),
      task('t_demo_4', 'Implement group workspace with invite codes', 'Sample task. Must feature: Group Workspace Creation (2–6 members).', 'review', 'critical', 1, raci('u_demo_dev', 'u_demo_pm', ['u_demo_ux'])),
      task('t_demo_5', 'Kanban board with RACI tags and due dates', 'Sample task. Must features: Kanban Task Board, RACI Role Assignment, Due Date Highlight.', 'in_progress', 'critical', -1, raci('u_demo_dev', 'u_demo_dev', ['u_demo_ux'], ['u_demo_pm'])),
      task('t_demo_6', 'Usability test of the main flow with 5 students', 'Sample task. Target: at least 4 of 5 complete the flow without help.', 'todo', 'high', 7, raci('u_demo_qa', 'u_demo_pm', ['u_demo_ux'], ['u_demo_dev'])),
      task('t_demo_7', 'Prepare final demo script', 'Sample task.', 'todo', 'medium', 12, raci('u_demo_pm', 'u_demo_pm', ['u_demo_dev', 'u_demo_ux', 'u_demo_qa']))
    ];

    return { version: 2, users, sessions: {}, workspaces: [ws], memberships, tasks, reviews: [] };
  }

  // ---------- persistence ----------
  function loadDb() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) {
        const db = JSON.parse(raw);
        if (db && db.version === 2) return db;
      }
    } catch (e) { /* fall through to seed */ }
    const db = createSeed();
    saveDb(db);
    return db;
  }
  function saveDb(db) {
    try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch (e) { console.error('Mock DB not saved', e); }
  }

  // ---------- DTO mappers (what the server would return) ----------
  function userDto(u) {
    return {
      id: u.id, fullName: u.fullName, email: u.email, accountRole: u.accountRole, createdAt: u.createdAt,
      emailReminders: u.emailReminders !== false // default on; older stored users have no field
    };
  }
  // All sprint labels in order; the last one is always currentSprint.
  function sprintsOf(ws) {
    const list = Array.isArray(ws.sprints) ? ws.sprints.slice() : [];
    if (!list.includes(ws.currentSprint)) list.push(ws.currentSprint);
    return list;
  }
  function seatsTaken(db, wsId) {
    return db.memberships.filter(m => m.workspaceId === wsId && m.memberRole !== 'observer').length;
  }
  const WIP_COLUMNS = ['todo', 'in_progress', 'review']; // done is never limited
  const COLUMN_LABELS = { todo: 'To Do', in_progress: 'In Progress', review: 'Review', done: 'Done' };
  /** Same rule as the backend: a task may not enter a column that is at its limit. */
  function checkWipLimit(db, ws, status) {
    const limit = (ws.wipLimits || {})[status];
    if (!limit) return;
    const count = db.tasks.filter(t => t.workspaceId === ws.id && t.status === status).length;
    if (count >= limit) {
      throw err.conflict('WIP_LIMIT_REACHED', `${COLUMN_LABELS[status]} is at its WIP limit (${limit}). Finish or move a task out of it first.`);
    }
  }
  function workspaceDto(db, ws, me) {
    const mine = db.memberships.find(m => m.workspaceId === ws.id && m.userId === me.id);
    return {
      id: ws.id, name: ws.name, courseCode: ws.courseCode, inviteCode: ws.inviteCode,
      currentSprint: ws.currentSprint, sprints: sprintsOf(ws), ownerId: ws.ownerId,
      memberCount: seatsTaken(db, ws.id), maxMembers: MAX_MEMBERS, createdAt: ws.createdAt,
      wipLimits: Object.fromEntries(WIP_COLUMNS.map(c => [c, (ws.wipLimits || {})[c] || null])),
      myMembership: { memberRole: mine ? mine.memberRole : 'observer', projectRole: mine ? mine.projectRole : null }
    };
  }
  function memberDto(db, m) {
    const u = db.users.find(x => x.id === m.userId);
    return {
      userId: m.userId, fullName: u ? u.fullName : 'Unknown user', email: u ? u.email : '',
      memberRole: m.memberRole, projectRole: m.projectRole, joinedAt: m.joinedAt
    };
  }
  function reviewDto(r) {
    return {
      id: r.id, workspaceId: r.workspaceId, sprint: r.sprint, revieweeId: r.revieweeId,
      technical: r.technical, communication: r.communication, reliability: r.reliability,
      comment: r.comment, createdAt: r.createdAt
    };
  }

  // ---------- validation shared by create/update task ----------
  function validateTaskFields(db, wsId, input, { partial }) {
    const details = {};
    const has = (k) => Object.prototype.hasOwnProperty.call(input, k);
    const out = {};

    if (!partial || has('title')) {
      const title = trim(input.title);
      if (!isStr(title) || title.length === 0) details.title = 'Title is required.';
      else if (title.length > 200) details.title = 'Title must be at most 200 characters.';
      else out.title = title;
    }
    if (has('description')) {
      const d = input.description == null ? '' : input.description;
      if (!isStr(d) || d.length > 2000) details.description = 'Description must be text up to 2000 characters.';
      else out.description = d.trim();
    } else if (!partial) out.description = '';

    if (has('status')) {
      if (!STATUSES.includes(input.status)) details.status = `Status must be one of ${STATUSES.join(', ')}.`;
      else out.status = input.status;
    } else if (!partial) out.status = 'todo';

    if (has('priority')) {
      if (!PRIORITIES.includes(input.priority)) details.priority = `Priority must be one of ${PRIORITIES.join(', ')}.`;
      else out.priority = input.priority;
    } else if (!partial) out.priority = 'medium';

    if (!partial || has('dueDate')) {
      if (!isValidDate(input.dueDate)) details.dueDate = 'Due date is required (YYYY-MM-DD).';
      else out.dueDate = input.dueDate;
    }

    if (!partial || has('raci')) {
      const r = input.raci;
      const seatIds = db.memberships
        .filter(m => m.workspaceId === wsId && m.memberRole !== 'observer')
        .map(m => m.userId);
      if (!r || typeof r !== 'object') {
        details.raci = 'RACI assignment is required.';
      } else {
        const c = Array.isArray(r.consultedIds) ? r.consultedIds : [];
        const i = Array.isArray(r.informedIds) ? r.informedIds : [];
        if (!r.responsibleId || !seatIds.includes(r.responsibleId)) details.raci = 'Exactly one Responsible (R) team member is required.';
        else if (!r.accountableId || !seatIds.includes(r.accountableId)) details.raci = 'Exactly one Accountable (A) team member is required.';
        else if ([...c, ...i].some(id => !seatIds.includes(id))) details.raci = 'Consulted/Informed must be team members of this workspace.';
        else if (new Set(c).size !== c.length || new Set(i).size !== i.length) details.raci = 'Duplicate people in Consulted/Informed.';
        else out.raci = { responsibleId: r.responsibleId, accountableId: r.accountableId, consultedIds: [...c], informedIds: [...i] };
      }
    }

    throwIfErrors(details);
    return out;
  }

  // ---------- the API ----------
  class MockApi {
    constructor({ latencyMs = 150 } = {}) {
      this.latencyMs = latencyMs;
      this.mode = 'mock';
      this.demoAccounts = [
        { email: 'pm@demo.test', label: 'Demo PM', role: 'Student · PM' },
        { email: 'dev@demo.test', label: 'Demo Developer', role: 'Student · DEV' },
        { email: 'qa@demo.test', label: 'Demo QA', role: 'Student · QA' },
        { email: 'instructor@demo.test', label: 'Demo Instructor', role: 'Instructor · read-only' }
      ];
      this.demoPassword = DEMO_PASSWORD;
    }

    hasSession() { return !!tokenStore.get(); }

    /** Mock-only utility (not part of the contract): wipe local data and re-seed. */
    resetData() { localStorage.removeItem(DB_KEY); tokenStore.set(null); loadDb(); }

    // Runs fn(db) after simulated latency; persists if fn mutated db; returns a deep copy.
    async _run(fn, { write = false } = {}) {
      await new Promise(r => setTimeout(r, this.latencyMs));
      const db = loadDb();
      const result = fn(db);
      if (write) saveDb(db);
      return result === undefined ? null : clone(result);
    }

    _me(db) {
      const token = tokenStore.get();
      const userId = token && db.sessions[token];
      const user = userId && db.users.find(u => u.id === userId);
      if (!user) { tokenStore.set(null); throw err.unauthorized(); }
      return user;
    }

    // Returns { ws, membership } or throws 404 for non-members (contract §2).
    _access(db, me, wsId, { write = false } = {}) {
      const ws = db.workspaces.find(w => w.id === wsId);
      const membership = ws && db.memberships.find(m => m.workspaceId === ws.id && m.userId === me.id);
      if (!ws || !membership) throw err.notFound('Workspace');
      if (write && membership.memberRole === 'observer') throw err.readOnly();
      return { ws, membership };
    }

    _openSession(db, user) {
      const token = `mock_${newId('tok')}`;
      db.sessions[token] = user.id;
      tokenStore.set(token);
      return { token, user: userDto(user) };
    }

    // ---- Auth ----
    register(input = {}) {
      return this._run(db => {
        const fullName = trim(input.fullName), email = trim(input.email || '').toLowerCase();
        const details = {};
        if (!isStr(fullName) || fullName.length < 2 || fullName.length > 80) details.fullName = 'Full name must be 2–80 characters.';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) details.email = 'Enter a valid email address.';
        if (!isStr(input.password) || input.password.length < 8) details.password = 'Password must be at least 8 characters.';
        if (!['student', 'instructor'].includes(input.accountRole)) details.accountRole = 'Choose student or instructor.';
        throwIfErrors(details);
        if (db.users.some(u => u.email === email)) throw err.conflict('EMAIL_TAKEN', 'An account with this email already exists.');
        const user = { id: newId('u'), fullName, email, password: input.password, accountRole: input.accountRole, createdAt: nowIso() };
        db.users.push(user);
        return this._openSession(db, user);
      }, { write: true });
    }

    login(input = {}) {
      return this._run(db => {
        const email = trim(input.email || '').toLowerCase();
        if (!email || !input.password) throw err.validation({ email: 'Email and password are required.' });
        const user = db.users.find(u => u.email === email);
        if (!user || user.password !== input.password) throw err.invalidCredentials();
        return this._openSession(db, user);
      }, { write: true });
    }

    logout() {
      return this._run(db => {
        const token = tokenStore.get();
        if (token) delete db.sessions[token];
        tokenStore.set(null);
        return null;
      }, { write: true });
    }

    /** Contract v1.2. No email in demo mode: the link is kept in `lastResetLink` and offered on screen. */
    requestPasswordReset(input = {}) {
      return this._run(db => {
        const email = trim(input.email || '').toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw err.validation({ email: 'Enter a valid email address.' });
        this.lastResetLink = null;
        const user = db.users.find(u => u.email === email);
        if (!user) return null;                       // same answer either way
        const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2, '0')).join('');
        db.passwordResets = (db.passwordResets || []).concat({ token, userId: user.id, expiresAt: Date.now() + 60 * 60000, usedAt: null });
        this.lastResetLink = `#/reset/${token}`;
        return null;
      }, { write: true });
    }

    confirmPasswordReset(input = {}) {
      return this._run(db => {
        const resets = db.passwordResets || [];
        const r = resets.find(x => x.token === input.token);
        if (!r || r.usedAt || r.expiresAt <= Date.now()) {
          throw new ApiError(422, 'INVALID_RESET_TOKEN', 'This reset link is invalid or has expired. Ask for a new one.');
        }
        const pass = input.newPassword;
        if (typeof pass !== 'string' || pass.length < 8 || pass.length > 128) throw err.validation({ newPassword: 'Password must be at least 8 characters.' });
        const user = db.users.find(u => u.id === r.userId);
        user.password = pass;
        resets.filter(x => x.userId === user.id && !x.usedAt).forEach(x => { x.usedAt = Date.now(); });
        for (const [tok, uid] of Object.entries(db.sessions)) if (uid === user.id) delete db.sessions[tok];
        return null;
      }, { write: true });
    }

    getMe() { return this._run(db => userDto(this._me(db))); }

    updateMe(input = {}) {
      return this._run(db => {
        const me = this._me(db);
        const has = (k) => Object.prototype.hasOwnProperty.call(input, k);
        if (!has('fullName') && !has('emailReminders')) throw err.validation({ _: 'Nothing to update.' });
        const details = {};
        const fullName = trim(input.fullName);
        if (has('fullName') && (!isStr(fullName) || fullName.length < 2 || fullName.length > 80)) details.fullName = 'Full name must be 2–80 characters.';
        if (has('emailReminders') && typeof input.emailReminders !== 'boolean') details.emailReminders = 'emailReminders must be true or false.';
        throwIfErrors(details);
        if (has('fullName')) me.fullName = fullName;
        if (has('emailReminders')) me.emailReminders = input.emailReminders;
        return userDto(me);
      }, { write: true });
    }

    // ---- Workspaces ----
    listWorkspaces() {
      return this._run(db => {
        const me = this._me(db);
        const ids = db.memberships.filter(m => m.userId === me.id).map(m => m.workspaceId);
        return db.workspaces.filter(w => ids.includes(w.id)).map(w => workspaceDto(db, w, me));
      });
    }

    createWorkspace(input = {}) {
      return this._run(db => {
        const me = this._me(db);
        if (me.accountRole !== 'student') throw err.forbidden('Only students can create workspaces. Instructors join with an invite code.');
        const name = trim(input.name), courseCode = trim(input.courseCode);
        const details = {};
        if (!isStr(name) || name.length < 2 || name.length > 80) details.name = 'Name must be 2–80 characters.';
        if (!isStr(courseCode) || courseCode.length < 1 || courseCode.length > 20) details.courseCode = 'Course code is required (max 20).';
        if (!PROJECT_ROLES.includes(input.projectRole)) details.projectRole = 'Choose your project role.';
        throwIfErrors(details);

        let code;
        do {
          code = 'TP-' + Array.from({ length: 4 }, () => INVITE_ALPHABET[Math.floor(Math.random() * INVITE_ALPHABET.length)]).join('');
        } while (db.workspaces.some(w => w.inviteCode === code));

        const ws = { id: newId('ws'), name, courseCode, inviteCode: code, currentSprint: 'Sprint 1', ownerId: me.id, createdAt: nowIso() };
        db.workspaces.push(ws);
        db.memberships.push({ workspaceId: ws.id, userId: me.id, memberRole: 'owner', projectRole: input.projectRole, joinedAt: nowIso() });
        return workspaceDto(db, ws, me);
      }, { write: true });
    }

    joinWorkspace(input = {}) {
      return this._run(db => {
        const me = this._me(db);
        const code = trim(input.inviteCode || '').toUpperCase();
        if (!code) throw err.validation({ inviteCode: 'Invite code is required.' });
        const ws = db.workspaces.find(w => w.inviteCode.toUpperCase() === code);
        if (!ws) throw new ApiError(404, 'INVITE_NOT_FOUND', `No workspace found with invite code "${code}".`);
        if (db.memberships.some(m => m.workspaceId === ws.id && m.userId === me.id)) return workspaceDto(db, ws, me);

        if (me.accountRole === 'instructor') {
          db.memberships.push({ workspaceId: ws.id, userId: me.id, memberRole: 'observer', projectRole: null, joinedAt: nowIso() });
        } else {
          if (!PROJECT_ROLES.includes(input.projectRole)) throw err.validation({ projectRole: 'Choose your project role.' });
          if (seatsTaken(db, ws.id) >= MAX_MEMBERS) throw err.conflict('WORKSPACE_FULL', `Workspace is full (max ${MAX_MEMBERS} members).`);
          db.memberships.push({ workspaceId: ws.id, userId: me.id, memberRole: 'member', projectRole: input.projectRole, joinedAt: nowIso() });
        }
        return workspaceDto(db, ws, me);
      }, { write: true });
    }

    getWorkspace(wsId) {
      return this._run(db => {
        const me = this._me(db);
        const { ws } = this._access(db, me, wsId);
        return workspaceDto(db, ws, me);
      });
    }

    updateWorkspace(wsId, patch = {}) {
      return this._run(db => {
        const me = this._me(db);
        const { ws } = this._access(db, me, wsId, { write: true });
        const details = {};
        const has = (k) => Object.prototype.hasOwnProperty.call(patch, k);
        if (!has('name') && !has('courseCode') && !has('currentSprint') && !has('wipLimits')) throw err.validation({ _: 'Nothing to update.' });
        const wip = patch.wipLimits;
        if (has('wipLimits')) {
          if (!wip || typeof wip !== 'object' || Array.isArray(wip)) details.wipLimits = 'This field cannot be null.';
          else for (const [col, v] of Object.entries(wip)) {
            if (!WIP_COLUMNS.includes(col)) details[`wipLimits.${col}`] = 'Unknown column (done is never limited).';
            else if (v !== null && !(Number.isInteger(v) && v >= 1 && v <= 50)) details[`wipLimits.${col}`] = `${col} limit must be a whole number 1–50, or null for no limit.`;
          }
        }
        const name = trim(patch.name), courseCode = trim(patch.courseCode), sprint = trim(patch.currentSprint);
        if (has('name') && (!isStr(name) || name.length < 2 || name.length > 80)) details.name = 'Name must be 2–80 characters.';
        if (has('courseCode') && (!isStr(courseCode) || !courseCode || courseCode.length > 20)) details.courseCode = 'Course code is required (max 20).';
        if (has('currentSprint') && (!isStr(sprint) || !sprint || sprint.length > 40)) details.currentSprint = 'Sprint label is required (max 40).';
        throwIfErrors(details);
        if (has('name')) ws.name = name;
        if (has('courseCode')) ws.courseCode = courseCode;
        if (has('wipLimits')) {
          ws.wipLimits = { ...(ws.wipLimits || {}) };
          for (const [col, v] of Object.entries(wip)) { if (v === null) delete ws.wipLimits[col]; else ws.wipLimits[col] = v; }
        }
        if (has('currentSprint') && sprint !== ws.currentSprint) {
          ws.sprints = sprintsOf(ws);                  // keep history of earlier sprints
          if (!ws.sprints.includes(sprint)) ws.sprints.push(sprint);
          else ws.sprints = ws.sprints.filter(s => s !== sprint).concat(sprint); // re-opened sprint moves to the end
          ws.currentSprint = sprint;
        }
        return workspaceDto(db, ws, me);
      }, { write: true });
    }

    listMembers(wsId) {
      return this._run(db => {
        const me = this._me(db);
        this._access(db, me, wsId);
        return db.memberships.filter(m => m.workspaceId === wsId).map(m => memberDto(db, m));
      });
    }

    updateMyMembership(wsId, input = {}) {
      return this._run(db => {
        const me = this._me(db);
        const { membership } = this._access(db, me, wsId, { write: true });
        if (!PROJECT_ROLES.includes(input.projectRole)) throw err.validation({ projectRole: 'Choose a valid project role.' });
        membership.projectRole = input.projectRole;
        return memberDto(db, membership);
      }, { write: true });
    }

    // ---- Tasks ----
    listTasks(wsId) {
      return this._run(db => {
        const me = this._me(db);
        this._access(db, me, wsId);
        return db.tasks.filter(t => t.workspaceId === wsId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      });
    }

    createTask(wsId, input = {}) {
      return this._run(db => {
        const me = this._me(db);
        const { ws } = this._access(db, me, wsId, { write: true });
        const fields = validateTaskFields(db, wsId, input, { partial: false });
        checkWipLimit(db, ws, fields.status);
        const t = nowIso();
        const task = {
          id: newId('t'), workspaceId: wsId, ...fields,
          createdBy: me.id, createdAt: t, updatedAt: t, completedAt: fields.status === 'done' ? t : null
        };
        db.tasks.push(task);
        return task;
      }, { write: true });
    }

    updateTask(wsId, taskId, patch = {}) {
      return this._run(db => {
        const me = this._me(db);
        const { ws } = this._access(db, me, wsId, { write: true });
        const task = db.tasks.find(t => t.id === taskId && t.workspaceId === wsId);
        if (!task) throw err.notFound('Task');
        if (!patch || Object.keys(patch).length === 0) throw err.validation({ _: 'Nothing to update.' });
        const fields = validateTaskFields(db, wsId, patch, { partial: true });
        if (fields.status && fields.status !== task.status) checkWipLimit(db, ws, fields.status);
        const wasDone = task.status === 'done';
        Object.assign(task, fields);
        const t = nowIso();
        task.updatedAt = t;
        if (!wasDone && task.status === 'done') task.completedAt = t;
        if (wasDone && task.status !== 'done') task.completedAt = null;
        return task;
      }, { write: true });
    }

    deleteTask(wsId, taskId) {
      return this._run(db => {
        const me = this._me(db);
        this._access(db, me, wsId, { write: true });
        const idx = db.tasks.findIndex(t => t.id === taskId && t.workspaceId === wsId);
        if (idx === -1) throw err.notFound('Task');
        db.tasks.splice(idx, 1);
        return null;
      }, { write: true });
    }

    // ---- Peer reviews ----
    submitPeerReview(wsId, input = {}) {
      return this._run(db => {
        const me = this._me(db);
        const { ws } = this._access(db, me, wsId, { write: true });
        const sprint = trim(input.sprint) || ws.currentSprint;
        const details = {};
        for (const k of ['technical', 'communication', 'reliability']) {
          if (!Number.isInteger(input[k]) || input[k] < 1 || input[k] > 5) details[k] = `${k} must be an integer 1–5.`;
        }
        const comment = input.comment == null ? '' : input.comment;
        if (!isStr(comment) || comment.length > 1000) details.comment = 'Comment must be up to 1000 characters.';
        if (sprint.length > 40) details.sprint = 'Sprint label too long.';
        throwIfErrors(details);
        if (sprint !== ws.currentSprint) {
          throw new ApiError(422, 'SPRINT_CLOSED', `${sprint} is closed. Reviews can only be submitted for the current sprint (${ws.currentSprint}).`);
        }

        const reviewee = db.memberships.find(m => m.workspaceId === wsId && m.userId === input.revieweeId && m.memberRole !== 'observer');
        if (!reviewee) throw err.validation({ revieweeId: 'Reviewee must be a team member of this workspace.' });
        if (input.revieweeId === me.id) throw new ApiError(422, 'SELF_REVIEW', 'Self-evaluation is not allowed.');
        if (db.reviews.some(r => r.workspaceId === wsId && r.sprint === sprint && r.reviewerId === me.id && r.revieweeId === input.revieweeId)) {
          throw err.conflict('ALREADY_REVIEWED', `You already reviewed this teammate for ${sprint}.`);
        }
        const review = {
          id: newId('pr'), workspaceId: wsId, sprint, reviewerId: me.id, revieweeId: input.revieweeId,
          technical: input.technical, communication: input.communication, reliability: input.reliability,
          comment: comment.trim(), createdAt: nowIso()
        };
        db.reviews.push(review);
        return reviewDto(review);
      }, { write: true });
    }

    listMyPeerReviews(wsId, sprint) {
      return this._run(db => {
        const me = this._me(db);
        const { ws } = this._access(db, me, wsId);
        const s = trim(sprint) || ws.currentSprint;
        return db.reviews.filter(r => r.workspaceId === wsId && r.sprint === s && r.reviewerId === me.id).map(reviewDto);
      });
    }

    getPeerReviewSummary(wsId, sprint) {
      return this._run(db => {
        const me = this._me(db);
        const { ws, membership } = this._access(db, me, wsId);
        const s = trim(sprint) || ws.currentSprint;
        const reviews = db.reviews.filter(r => r.workspaceId === wsId && r.sprint === s);
        const avg = (arr) => (arr.length ? Math.round((arr.reduce((a, b) => a + b, 0) / arr.length) * 100) / 100 : null);
        const members = db.memberships
          .filter(m => m.workspaceId === wsId && m.memberRole !== 'observer')
          .map(m => {
            const rs = reviews.filter(r => r.revieweeId === m.userId);
            return {
              userId: m.userId,
              reviewCount: rs.length,
              givenCount: reviews.filter(r => r.reviewerId === m.userId).length,
              average: avg(rs.map(r => (r.technical + r.communication + r.reliability) / 3)),
              technical: avg(rs.map(r => r.technical)),
              communication: avg(rs.map(r => r.communication)),
              reliability: avg(rs.map(r => r.reliability))
            };
          });
        const comments = membership.memberRole === 'observer'
          ? reviews.map(r => ({ revieweeId: r.revieweeId, comment: r.comment, technical: r.technical, communication: r.communication, reliability: r.reliability }))
          : [];
        return { sprint: s, members, comments };
      });
    }
  }

  window.MockApi = MockApi;
})();
