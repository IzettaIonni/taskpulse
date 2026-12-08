# TaskPulse Improvements Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement every item of `docs/IMPROVEMENT_PLAN.md` except 1.2 (HTTP→HTTPS redirect, blocked on the certificate), SSO and ICS.

**Architecture:** Frontend stays build-free classic scripts (works from `file://` in mock mode and from Caddy in production), split by feature; Tailwind is compiled once into a committed `css/tailwind.css`. The UI renders into fixed regions (header / banner / main / footer) instead of one `innerHTML`. Backend changes are additive to contract v1.1.0 → v1.2.0.

**Tech Stack:** vanilla JS, Tailwind CSS 3.4.17 (CLI), Playwright e2e + axe-core 4.10.2; FastAPI/SQLAlchemy/PostgreSQL backend (unchanged stack); Docker Compose; GitHub Actions.

**Spec:** `docs/IMPROVEMENT_PLAN.md` (what and why), `docs/openapi.yaml` + `docs/API_CONTRACT.md` (contract; every change additive), `docs/superpowers/plans/2026-12-01-fastapi-backend.md` (backend conventions).

## Global Constraints

- `index.html` must keep working when opened from disk (`file://`) in mock mode: no ES modules, no bundler.
- No CDN for CSS. `npm run build:css` regenerates `css/tailwind.css`; the file is committed.
- Contract changes are additive only; bump `info.version` to 1.2.0 and add a row to `API_CONTRACT.md` §7.
- Every task: backend `cd backend && python3 -m pytest` green, `TARGET=mock node e2e/run.js` and `TARGET=http node e2e/run.js` green.
- Mock (`js/api/mock.js`) implements every new API rule exactly like the backend.
- UI copy in English (existing UI language).

## Review Focus

1. Polling must not clobber what the user is doing: open modal, unsaved peer-review draft, drag in progress, focused search box.
2. Undo after delete must restore the same task content (title, RACI, due date, status), not a blank copy.
3. Rate limit must not lock out a user for others' failures (key = IP + email), and a successful login resets the counter.
4. Password reset tokens: single use, expire, stored hashed, and the request endpoint never reveals whether an email exists.
5. WIP limit: moving a card *out* of a full column or *within* it must stay possible; only entering a full column is blocked.

---

### Task 1: Local Tailwind build + favicon (plan 1.7)
**Files:** Create `package.json`, `tailwind.config.js`, `css/tailwind.input.css`, `css/tailwind.css`, `favicon.svg`; Modify `index.html`, `e2e/harness.js`, `e2e/run.js`, `.gitignore`.
- [ ] Test: new check in `e2e/core.spec.js` — `index.html` contains no `cdn.tailwindcss.com`; the page renders styled with the CDN route *removed* from the harness (a `.task-card` has a non-zero border radius).
- [ ] Implement: `npm run build:css` = `tailwindcss -c tailwind.config.js -i css/tailwind.input.css -o css/tailwind.css --minify`; config holds the navy colours + Inter font now inline in `index.html`; `<link rel="icon" href="favicon.svg">`. Harness stops routing the CDN.
- [ ] Run all suites; commit `feat(frontend): build Tailwind locally, add favicon`.

### Task 2: Split `js/app.js` by feature (plan 4.1, ruled: no Vite)
**Files:** Create `js/ui/core.js` (constants, utils, icons, toasts, errors, form validation), `js/ui/state.js` (store, ui prefs, loading, data actions), `js/ui/auth.js`, `js/ui/workspaces.js`, `js/ui/tasks.js`, `js/ui/peer.js`, `js/ui/views/board.js`, `js/ui/views/peer.js`, `js/ui/views/instructor.js`, `js/ui/views/teams.js`, `js/ui/shell.js` (header, footer, render, boot); Delete `js/app.js`; Modify `index.html` script order.
- [ ] Pure move, no behaviour change. Test = all e2e suites green before and after; `node --check` on every file.
- [ ] Commit `refactor(frontend): split app.js into feature files`.

### Task 3: Accessibility (plan 1.3)
**Files:** Modify `js/ui/core.js` (modal), `js/ui/auth.js`, CSS tokens; Create `e2e/a11y.spec.js`; `e2e/package.json` with `axe-core@4.10.2`.
- [ ] Tests: axe on auth, board, task modal, peer, instructor, teams → zero `critical`/`serious`; Tab ×25 inside the task modal never leaves it; after Escape focus returns to the button that opened it.
- [ ] Implement: focus trap (Tab/Shift+Tab wrap), restore focus, auth mode switch as two buttons with `aria-pressed` (no `tablist`), `<main>` landmark on auth, one `h1` per view, contrast: replace `text-slate-400` text with `text-slate-500`+ where axe flags.
- [ ] Commit `fix(frontend): keyboard focus, ARIA and contrast (axe clean)`.

### Task 4: Region rendering (plan 2.5)
**Files:** Modify `js/ui/shell.js`, `index.html`.
- [ ] Tests: the `<header>` element is the same node after moving a card; window scroll position is kept after moving a card at the bottom of the page.
- [ ] Implement `render()` writing into `#app-header`, `#app-banner`, `#app-main`, `#app-footer`; a region is replaced only when its HTML string changed.
- [ ] Commit `perf(frontend): re-render only changed regions`.

### Task 5: Live board updates (plan 1.4)
**Files:** Modify `js/config.js` (`pollIntervalMs` default 25000; `?poll=<ms>` for tests, local dev only), `js/ui/state.js`.
- [ ] Tests (mock, two pages in one context share localStorage): page B moves a card; page A shows it within 2× interval without reload; with a task modal open on A nothing re-renders until it closes; a hidden tab does not poll; returning to the tab refreshes at once.
- [ ] Implement `startPolling()`: fetch tasks+members+workspace+review summary, re-render only if the JSON differs; skip while a modal is open, a drag is active, or the search box is focused; "Updated just now" indicator in the board header.
- [ ] Commit `feat(frontend): live board updates`.

### Task 6: Onboarding for an empty workspace (plan 1.5)
**Files:** Modify `js/ui/views/board.js`.
- [ ] Test: a new workspace (0 tasks, 1 member) shows a 3-step card (invite code with Copy, Create first task, Assign R and A); steps tick when done; card disappears when the team has ≥2 members and ≥1 task; observers never see it.
- [ ] Commit `feat(frontend): onboarding checklist for a new workspace`.

### Task 7: Mobile board (plans 1.6, 2.1, toast part of 2.6)
**Files:** Modify `js/ui/views/board.js`, `css/app.css`, `js/ui/core.js` (toasts).
- [ ] Tests at 390×844: board page height ≤ 1.4 × viewport; column chips (“To Do 2 …”) scroll the board to that column; Filters collapse behind a “Filters” button; each card has “Move to…” (select) that moves it; toasts sit above the bottom edge and never cover a card's buttons (top-centre on mobile).
- [ ] Implement: below `md`, columns are a horizontal scroll-snap strip (85 % width each), empty columns min-height 160 px.
- [ ] Commit `feat(frontend): mobile board with swipeable columns and Move to…`.

### Task 8: Task view mode + Undo (plans 2.2, 2.4)
**Files:** Modify `js/ui/tasks.js`, `js/ui/core.js` (toast with action).
- [ ] Tests: clicking a card opens a read-only view (title, description, status, priority, due, R/A/C/I names, created/updated/completed); “Edit” switches to the form; delete is one click and the toast “Task deleted — Undo” restores an identical task (new id allowed; same title/description/status/priority/due/RACI); move toast has Undo that moves it back.
- [ ] Commit `feat(frontend): task view, one-click delete with undo`.

### Task 9: Hash routing (plan 2.3)
**Files:** Modify `js/ui/shell.js`, `js/ui/state.js`.
- [ ] Routes: `#/ws/<id>/board|peer|instructor|teams`, `#/ws/<id>/task/<taskId>`. Tests: tab clicks change the hash; Back returns to the previous tab; opening `#/ws/ws_demo/task/t_demo_5` after login shows that task's view; unknown ids fall back to the board with a toast.
- [ ] Commit `feat(frontend): shareable links and back button`.

### Task 10: Cards — avatars and sorting (plan 2.6)
**Files:** Modify `js/ui/views/board.js`.
- [ ] Tests: card shows R and A as initials avatars with full names in `title`/`aria-label`; a “Sort” select (Created · Due date · Priority) reorders cards inside every column and is remembered across reloads.
- [ ] Commit `feat(frontend): avatars on cards, sort within columns`.

### Task 11: WIP limits (plan 4.2) — contract v1.2
**Files:** backend `models.py` + migration `0002`, `schemas.py`, `routers/workspaces.py`, `routers/tasks.py`; `js/api/mock.js`; UI board + settings; `docs/openapi.yaml`, `docs/API_CONTRACT.md`.
- [ ] Contract: `Workspace.wipLimits: {todo?, in_progress?, review?}` (int 1–50 or null = no limit; `done` never limited), set via `PATCH /workspaces/{id}`; moving/creating a task *into* a column that is at its limit → 409 `WIP_LIMIT_REACHED`.
- [ ] Tests (pytest + e2e): limit 2 on In Progress with 2 cards → third move 409; move out and within stays allowed; header shows “2/2” and highlights a full column; mock behaves the same.
- [ ] Commit `feat: WIP limits per column`.

### Task 12: Auth hardening + API minors (plans 1.8, 3.4) — contract v1.2
**Files:** backend `security.py`/`routers/auth.py` (rate limiter), `reminders.py` (session cleanup + SMTP 465), `errors.py` (405 → `METHOD_NOT_ALLOWED`, invalid JSON key `_`); contract docs; `.env.example` note on hex password (I-19).
- [ ] Rate limit: 5 failed logins per (client IP, email) in 15 min → 429 `TOO_MANY_ATTEMPTS` with `Retry-After`; success resets; in-memory (single worker, documented).
- [ ] Tests for each item, incl. Review Focus 3; hourly job deletes sessions expired >1 day.
- [ ] Commit `fix(backend): login rate limit, session cleanup, API error minors`.

### Task 13: Password reset by email (plan 4.3) — contract v1.2
**Files:** backend migration `0003` (`password_resets`: token_hash pk, user_id, expires_at, used_at), `routers/auth.py`, `reminders.py` (reuse `send_email`); mock; UI “Forgot password?” + reset form via `#/reset/<token>`; contract docs.
- [ ] `POST /auth/password-reset` {email} → always 204; `POST /auth/password-reset/confirm` {token, newPassword} → 204 and all sessions of that user revoked; token 32 bytes urlsafe, sha256 stored, 60 min TTL, single use. Errors: 422 `INVALID_RESET_TOKEN`.
- [ ] Tests: Review Focus 4 + happy path; e2e in http mode reads the token from the API log? → no: test-only env `RESET_TOKEN_SINK=file` writes the link to a file the e2e reads; disabled unless `APP_ENV != production`.
- [ ] Commit `feat: password reset by email`.

### Task 14: Dark theme (plan 4.3)
**Files:** `tailwind.config.js` (`darkMode: 'class'`), views, profile menu toggle (System / Light / Dark, remembered).
- [ ] Tests: toggle sets `html.dark`; axe on board and modal in dark mode → zero critical/serious; choice survives reload.
- [ ] Commit `feat(frontend): dark theme`.

### Task 15: Backups (plan 1.1)
**Files:** Create `deploy/backup.sh` (pg_dump from the `db` container, gzip, keep 7, timestamped), `deploy/restore.sh` (with confirmation prompt), README section with the cron line.
- [ ] Test locally against the test Postgres: backup → drop table → restore → row counts equal (`backend/tests/test_backup_scripts.py`, skipped if `pg_dump` missing).
- [ ] Commit `ops: database backup and restore scripts`.

### Task 16: Deploy script, healthcheck, edge sample (plans 3.2, 3.3)
**Files:** Create `deploy/update.sh` (pull → build → up → wait for `/api/v1/openapi.json` 200 via the caddy container → print status; non-zero exit on failure), `deploy/edge/Caddyfile.example`; Modify `deploy/docker-compose.yml` (api healthcheck with python urllib; caddy `depends_on: api: condition: service_healthy`).
- [ ] Verify `docker compose config` and `bash -n`.
- [ ] Commit `ops: one-command update, API healthcheck`.

### Task 17: CI (plan 3.1)
**Files:** Create `.github/workflows/ci.yml`: Postgres 16 service; Python 3.13 → `pip install -r backend/requirements-dev.txt` → pytest; Node 20 → Playwright Chromium → e2e mock + http.
- [ ] Verify YAML parses; push; read the run result with `gh run list`/`gh run view`. If pushing workflow files is refused by permissions, stop and report.
- [ ] Commit `ci: backend tests and e2e on every push`.
