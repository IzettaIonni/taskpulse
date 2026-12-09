/**
 * ApiError + HttpApi — REST client implementing docs/openapi.yaml.
 * Every method returns a Promise and rejects with ApiError on failure.
 */
(function () {
  class ApiError extends Error {
    constructor(status, code, message, details) {
      super(message || code);
      this.name = 'ApiError';
      this.status = status;     // HTTP status (0 = network failure)
      this.code = code;         // stable machine code, e.g. WORKSPACE_FULL
      this.details = details || null;
    }
  }

  const TOKEN_KEY = 'taskpulse.token';
  const tokenStore = {
    get() { try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; } },
    set(token) { try { token ? localStorage.setItem(TOKEN_KEY, token) : localStorage.removeItem(TOKEN_KEY); } catch (e) { /* storage blocked */ } }
  };

  const enc = encodeURIComponent;
  const sprintQuery = (sprint) => (sprint ? `?sprint=${enc(sprint)}` : '');

  class HttpApi {
    constructor(baseUrl) {
      this.baseUrl = String(baseUrl || '').replace(/\/+$/, '');
      this.mode = 'http';
      this.demoAccounts = []; // filled by loadDemo() on a demo server
      this.demoPassword = null;
    }

    /** Public demo accounts (GET /demo, contract v1.3). Only a demo server has them; never throws. */
    async loadDemo() {
      try {
        const info = await this.request('GET', '/demo', undefined, { auth: false });
        this.demoAccounts = Array.isArray(info && info.accounts) ? info.accounts : [];
        this.demoPassword = info ? info.password : null;
      } catch (e) {
        this.demoAccounts = [];
      }
      return this.demoAccounts;
    }

    hasSession() { return !!tokenStore.get(); }

    async request(method, path, body, { auth = true } = {}) {
      const headers = { Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      const token = tokenStore.get();
      if (auth && token) headers.Authorization = `Bearer ${token}`;

      let res;
      try {
        res = await fetch(this.baseUrl + path, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined
        });
      } catch (e) {
        throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection or the API URL.');
      }

      if (res.status === 204) return null;
      const text = await res.text();
      let data = null;
      if (text) {
        try { data = JSON.parse(text); } catch (e) { data = null; }
      }
      if (!res.ok) {
        const err = (data && data.error) || {};
        if (res.status === 401 && auth) tokenStore.set(null);
        throw new ApiError(res.status, err.code || `HTTP_${res.status}`, err.message || res.statusText || 'Request failed', err.details);
      }
      return data;
    }

    // ---- Auth ----
    async register(input) {
      const session = await this.request('POST', '/auth/register', input, { auth: false });
      tokenStore.set(session.token);
      return session;
    }
    async login(input) {
      const session = await this.request('POST', '/auth/login', input, { auth: false });
      tokenStore.set(session.token);
      return session;
    }
    async logout() {
      try { await this.request('POST', '/auth/logout'); } finally { tokenStore.set(null); }
      return null;
    }
    requestPasswordReset(input) { return this.request('POST', '/auth/password-reset', input, { auth: false }); }
    confirmPasswordReset(input) { return this.request('POST', '/auth/password-reset/confirm', input, { auth: false }); }
    getMe() { return this.request('GET', '/me'); }
    updateMe(input) { return this.request('PATCH', '/me', input); }

    // ---- Workspaces ----
    listWorkspaces() { return this.request('GET', '/workspaces'); }
    createWorkspace(input) { return this.request('POST', '/workspaces', input); }
    joinWorkspace(input) { return this.request('POST', '/workspaces/join', input); }
    getWorkspace(wsId) { return this.request('GET', `/workspaces/${enc(wsId)}`); }
    updateWorkspace(wsId, patch) { return this.request('PATCH', `/workspaces/${enc(wsId)}`, patch); }
    listMembers(wsId) { return this.request('GET', `/workspaces/${enc(wsId)}/members`); }
    updateMyMembership(wsId, input) { return this.request('PATCH', `/workspaces/${enc(wsId)}/members/me`, input); }

    // ---- Tasks ----
    listTasks(wsId) { return this.request('GET', `/workspaces/${enc(wsId)}/tasks`); }
    createTask(wsId, input) { return this.request('POST', `/workspaces/${enc(wsId)}/tasks`, input); }
    updateTask(wsId, taskId, patch) { return this.request('PATCH', `/workspaces/${enc(wsId)}/tasks/${enc(taskId)}`, patch); }
    deleteTask(wsId, taskId) { return this.request('DELETE', `/workspaces/${enc(wsId)}/tasks/${enc(taskId)}`); }

    // ---- Peer reviews ----
    submitPeerReview(wsId, input) { return this.request('POST', `/workspaces/${enc(wsId)}/peer-reviews`, input); }
    listMyPeerReviews(wsId, sprint) { return this.request('GET', `/workspaces/${enc(wsId)}/peer-reviews/mine${sprintQuery(sprint)}`); }
    getPeerReviewSummary(wsId, sprint) { return this.request('GET', `/workspaces/${enc(wsId)}/peer-reviews/summary${sprintQuery(sprint)}`); }
  }

  window.ApiError = ApiError;
  window.TaskPulseTokenStore = tokenStore;
  window.HttpApi = HttpApi;
})();
