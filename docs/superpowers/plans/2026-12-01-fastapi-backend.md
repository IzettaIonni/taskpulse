# TaskPulse Backend (FastAPI) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A FastAPI + PostgreSQL backend that implements `docs/openapi.yaml` v1.1.0 exactly, so the existing frontend works with `apiMode: 'http'`, deployable on a VPS with Docker Compose.

**Architecture:** One FastAPI app under `backend/app`, synchronous SQLAlchemy 2.0 over PostgreSQL 16, Alembic migrations. Routers per resource (auth, workspaces, tasks, peer reviews) share one access helper and one error type that renders the contract's `{"error":{code,message,details}}`. An in-process APScheduler job sends deadline reminders. In production Caddy serves the static frontend at `/` and proxies `/api/*` to the app (same origin, no CORS).

**Tech Stack:** Python 3.13, FastAPI 0.165, Pydantic 2.14 + pydantic-settings 2.16, SQLAlchemy 2.1 (sync) + psycopg 3.3, Alembic 1.20, bcrypt 5.0, APScheduler 3.11, pytest 9.2 + httpx 0.29, Schemathesis 4.34, Docker Compose + Caddy 2.

**Spec:**
- `docs/openapi.yaml` — formal contract (source of truth for paths, schemas, status codes, error codes).
- `docs/API_CONTRACT.md` — roles/permissions table (§2), business rules (§3, items 1–10), error table (§4).
- `js/api/mock.js` — reference implementation: every rule and every error message already exists there; port behaviour, not just schemas.

## Global Constraints

- Base path `/api/v1`. JSON only, camelCase field names in requests and responses.
- Every error response body is exactly `{"error": {"code": str, "message": str, "details"?: {field: str}}}`. Never FastAPI's default `{"detail": ...}`, never a stack trace.
- Error codes are only those in `components.schemas.Error.code.enum`; status codes as in `API_CONTRACT.md` §4.
- IDs are opaque strings `<prefix>_<uuid4 hex>`; prefixes: `u`, `ws`, `t`, `pr`.
- Dates `YYYY-MM-DD`; timestamps ISO 8601 UTC with `Z` or `+00:00`.
- Passwords: bcrypt, min length 8. Session tokens: 32 random bytes urlsafe; only `sha256(token)` is stored.
- Emails are trimmed and lower-cased before storing and before lookup.
- `MAX_MEMBERS = 6`; observers do not take seats. Invite code alphabet `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, format `TP-XXXX`.
- Non-members get **404**, not 403, for any workspace-scoped route.
- Single uvicorn worker in production (the reminder scheduler runs in-process).
- All configuration via environment variables (see Task 1 `Settings`); no secrets in the repo.

## Review Focus

1. **Email case/whitespace** — `" PM@Demo.Test "` must register and log in as `pm@demo.test`; registering it twice → 409 `EMAIL_TAKEN`. Test in Task 3.
2. **Concurrent joins** — two students joining a 5/6 workspace at the same moment must not produce 7 seats; the second gets 409 `WORKSPACE_FULL`. Lock the workspace row (`SELECT … FOR UPDATE`) in join. Test in Task 4.
3. **Malformed requests** — invalid JSON, wrong types (`"technical": "5"`), missing body → 422 `VALIDATION_ERROR` in the contract shape with per-field `details`, never `{"detail": [...]}`. Test in Task 1 and Task 5.
4. **Dead or garbage tokens** — after logout, with a random string, or with no `Bearer` prefix → 401 `UNAUTHORIZED`, never 500. Test in Task 3.
5. **Reminder duplicates** — running the job twice the same day, or after a restart, sends one email per task per day. Test in Task 7.

---

## File Structure

```
backend/
  requirements.txt            runtime deps (pinned)
  requirements-dev.txt        -r requirements.txt + pytest, httpx, schemathesis
  alembic.ini
  migrations/env.py
  migrations/versions/0001_initial.py
  app/__init__.py
  app/main.py                 create_app(): routers, error handlers, contract-backed /api/v1/openapi.json, scheduler start/stop
  app/config.py               Settings (env vars)
  app/db.py                   engine, SessionLocal, get_db()
  app/errors.py               ApiError + exception handlers
  app/models.py               SQLAlchemy tables
  app/schemas.py              Pydantic DTOs (camelCase)
  app/ids.py                  new_id(prefix), new_invite_code()
  app/security.py             passwords, tokens, current_user dependency
  app/access.py               workspace access helper
  app/routers/auth.py         /auth/*, /me
  app/routers/workspaces.py   /workspaces*, /members*
  app/routers/tasks.py        /workspaces/{id}/tasks*
  app/routers/peer_reviews.py /workspaces/{id}/peer-reviews*
  app/reminders.py            due-reminder query, mail sending, scheduler
  app/seed.py                 demo data for local dev/e2e (refuses to run when APP_ENV=production)
  tests/conftest.py           test DB lifecycle, client, helper factories
  tests/test_errors.py  tests/test_auth.py  tests/test_workspaces.py
  tests/test_tasks.py   tests/test_peer_reviews.py  tests/test_reminders.py
  tests/test_contract.py      Schemathesis + route/spec parity
  Dockerfile
deploy/
  docker-compose.yml          db, api, caddy
  Caddyfile
  .env.example
e2e/
  run.js                      browser e2e (moved from scratch), TARGET=mock|http
js/runtime-config.js          NEW: `window.TASKPULSE_RUNTIME = null;` (overridden by Caddy in prod)
js/config.js                  MODIFY: apply window.TASKPULSE_RUNTIME
index.html                    MODIFY: load js/runtime-config.js before js/config.js
README.md                     MODIFY: backend + deploy sections
```

Local test database: PostgreSQL 16 at `/usr/lib/postgresql/16/bin`. Start once per machine:

```bash
mkdir -p /tmp/tp-pg && /usr/lib/postgresql/16/bin/initdb -D /tmp/tp-pg -U postgres --auth=trust >/dev/null && /usr/lib/postgresql/16/bin/pg_ctl -D /tmp/tp-pg -o "-p 5433 -k /tmp" -l /tmp/tp-pg.log start
```

Tests use `TEST_DATABASE_URL=postgresql+psycopg://postgres@localhost:5433/taskpulse_test` (default in conftest).

---

### Task 1: Skeleton, config, DB session, contract-shaped errors

**Files:**
- Create: `backend/requirements.txt`, `backend/requirements-dev.txt`, `backend/app/__init__.py`, `backend/app/main.py`, `backend/app/config.py`, `backend/app/db.py`, `backend/app/errors.py`, `backend/app/ids.py`, `backend/tests/conftest.py`
- Test: `backend/tests/test_errors.py`

**Interfaces:**
- Produces:
  - `Settings` (pydantic-settings, env prefix none): `database_url: str`, `app_env: str = "development"`, `session_ttl_days: int = 30`, `cors_origins: list[str] = []`, `reminders_enabled: bool = True`, `reminder_interval_minutes: int = 60`, `reminder_timezone: str = "Asia/Almaty"`, `smtp_host: str | None = None`, `smtp_port: int = 587`, `smtp_user: str | None = None`, `smtp_password: str | None = None`, `smtp_from: str = "TaskPulse <no-reply@taskpulse.local>"`. `get_settings() -> Settings` (lru_cache).
  - `db.engine`, `db.SessionLocal`, `db.get_db() -> Iterator[Session]` (commit on success, rollback on exception).
  - `class ApiError(Exception): __init__(self, status: int, code: str, message: str, details: dict[str, str] | None = None)` plus helpers `validation(details: dict[str,str], message: str | None = None)`, `unauthorized()`, `forbidden(msg)`, `read_only()`, `not_found(what: str)`, `conflict(code, msg)` — messages copied from `js/api/mock.js` `err` object.
  - `install_error_handlers(app)`: `ApiError` → its JSON; `RequestValidationError` → 422 `VALIDATION_ERROR`, `details` keyed by the **top-level body field** (`loc[1]`, e.g. `raci` for `raci.responsibleId`), message = first detail; `StarletteHTTPException` 404/405 → `NOT_FOUND`/`VALIDATION_ERROR` shape; any other `Exception` → 500 `INTERNAL_ERROR` "Something went wrong." (log the traceback server-side).
  - `ids.new_id(prefix: str) -> str`, `ids.new_invite_code() -> str`.
  - `main.create_app(settings: Settings | None = None) -> FastAPI` mounting all routers under `/api/v1`; adds `CORSMiddleware` (methods `GET, POST, PATCH, DELETE`, headers `Authorization, Content-Type`) only when `settings.cors_origins` is non-empty (production is same-origin, dev needs it); FastAPI's own docs disabled (`openapi_url=None`) — Task 8 serves the contract instead.
  - `Settings` also has `contract_path: str = "../docs/openapi.yaml"` (used by Task 8).
  - `conftest`: session-scoped fixture creates `taskpulse_test`, runs `alembic upgrade head` (after Task 2; before that `Base.metadata.create_all`), function-scoped fixture truncates all tables; `client` fixture = `TestClient(create_app())`.

- [ ] **Step 1: Write failing tests** in `tests/test_errors.py`:
  - `test_unknown_route_returns_contract_404`: `GET /api/v1/nope` → 404, body `{"error": {"code": "NOT_FOUND", ...}}`, `"detail" not in body`.
  - `test_invalid_json_returns_validation_error`: `POST /api/v1/auth/login` with `content=b"{bad"` and JSON content-type → 422, `code == "VALIDATION_ERROR"`.
  - `test_unhandled_exception_is_internal_error`: register a temporary route raising `RuntimeError` → 500, `code == "INTERNAL_ERROR"`, response text has no `"Traceback"`.
- [ ] **Step 2:** `cd backend && pip install -r requirements-dev.txt && pytest tests/test_errors.py -v` → FAIL (import errors).
- [ ] **Step 3:** Implement the files above. Pin `requirements.txt`: `fastapi==0.165.0`, `uvicorn[standard]==0.55.0`, `sqlalchemy==2.1.9`, `psycopg[binary]==3.3.9`, `alembic==1.20.1`, `pydantic==2.14.4`, `pydantic-settings==2.16.3`, `email-validator==2.4.0`, `bcrypt==5.0.0`, `apscheduler==3.11.3`, `pyyaml==6.0.4`. Dev: `pytest==9.2.0`, `httpx==0.29.0`, `schemathesis==4.34.4`.
- [ ] **Step 4:** `pytest tests/test_errors.py -v` → 3 passed.
- [ ] **Step 5:** Commit `feat(backend): app skeleton with contract-shaped errors`.

### Task 2: Data model and first migration

**Files:**
- Create: `backend/app/models.py`, `backend/alembic.ini`, `backend/migrations/env.py`, `backend/migrations/versions/0001_initial.py`
- Modify: `backend/tests/conftest.py` (switch to `alembic upgrade head`)
- Test: `backend/tests/test_schema.py`

**Interfaces:**
- Produces ORM classes (declarative `Base`), snake_case columns:
  - `User`: `id` pk text, `full_name`, `email` unique, `password_hash`, `account_role` (check `student|instructor`), `email_reminders` bool default true, `created_at` timestamptz.
  - `Session`: `token_hash` pk text, `user_id` fk→users cascade, `created_at`, `expires_at`.
  - `Workspace`: `id`, `name`, `course_code`, `invite_code` unique, `current_sprint`, `sprints` `ARRAY(Text)` not null, `owner_id` fk→users, `created_at`.
  - `Membership`: pk(`workspace_id`, `user_id`), `member_role` (check `owner|member|observer`), `project_role` nullable (check `PM|DEV|UX|QA|OTHER`), `joined_at`.
  - `Task`: `id`, `workspace_id` fk cascade, `title`, `description` default '', `status` (check `todo|in_progress|review|done`), `priority` (check `low|medium|high|critical`), `due_date` date, `responsible_id` fk→users, `accountable_id` fk→users, `consulted_ids` `ARRAY(Text)`, `informed_ids` `ARRAY(Text)`, `created_by`, `created_at`, `updated_at`, `completed_at` nullable. Index (`workspace_id`, `created_at`).
  - `PeerReview`: `id`, `workspace_id` fk cascade, `sprint`, `reviewer_id`, `reviewee_id`, `technical|communication|reliability` smallint check 1–5, `comment` default '', `created_at`; unique (`workspace_id`, `sprint`, `reviewer_id`, `reviewee_id`).
  - `ReminderLog`: pk(`task_id`, `user_id`, `sent_on` date), `task_id` fk cascade.
  - C/I as arrays is a deliberate MVP trade-off (no FK); membership is validated in app code (Task 5).

- [ ] **Step 1: Failing test** `test_migration_creates_all_tables`: inspector on test DB lists exactly `users, sessions, workspaces, memberships, tasks, peer_reviews, reminder_log, alembic_version`.
- [ ] **Step 2:** `pytest tests/test_schema.py -v` → FAIL.
- [ ] **Step 3:** Write models + hand-checked `0001_initial.py` (autogenerate, then review the constraints are present). `env.py` reads `DATABASE_URL` from `Settings`.
- [ ] **Step 4:** `pytest -v` → all pass; also `alembic downgrade base && alembic upgrade head` on the test DB succeeds.
- [ ] **Step 5:** Commit `feat(backend): database schema and initial migration`.

### Task 3: Auth and profile (`/auth/register`, `/auth/login`, `/auth/logout`, `GET/PATCH /me`)

**Files:**
- Create: `backend/app/security.py`, `backend/app/schemas.py` (auth part + `CamelModel` base), `backend/app/routers/auth.py`
- Test: `backend/tests/test_auth.py`

**Interfaces:**
- Consumes: `ApiError` helpers, `get_db`, `models.User/Session`, `ids.new_id`.
- Produces:
  - `schemas.CamelModel(BaseModel)`: `model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, from_attributes=True)`; every DTO inherits it. `UserOut`, `SessionOut{token, user}`, `RegisterIn`, `LoginIn`, `UpdateMeIn` (both fields optional; "at least one" enforced in the route via `model_fields_set` → `validation({"_": "Nothing to update."})`).
  - `security.hash_password(pw: str) -> str`, `verify_password(pw: str, hashed: str) -> bool`, `issue_session(db, user) -> str` (returns raw token), `current_user(db=Depends(get_db), authorization: str | None = Header(None)) -> models.User` (raises `unauthorized()` for missing/expired/unknown/badly-formatted), `current_token_hash` used by logout.
  - Helper for tests in conftest: `register(client, email, role="student", name=None) -> tuple[str, dict]` returning `(token, user)`; `auth(token) -> dict` headers.

- [ ] **Step 1: Failing tests** (`tests/test_auth.py`), copying messages from mock.js:
  - `test_register_returns_201_session_and_user` (user has `emailReminders is True`, no `password`/`passwordHash` keys).
  - `test_register_normalizes_email` (`" PM@Demo.Test "` → `"pm@demo.test"`; login with `"pm@demo.test"` works).
  - `test_register_duplicate_email_409_email_taken`.
  - `test_register_short_password_422_details_password`.
  - `test_login_wrong_password_401_invalid_credentials` and `test_login_unknown_email_same_error` (same code & message).
  - `test_me_requires_token` (no header, `"Bearer nonsense"`, `"Token x"` → all 401 `UNAUTHORIZED`).
  - `test_logout_invalidates_token` (204, then `/me` → 401).
  - `test_patch_me_partial` (`{"emailReminders": false}` keeps name; `{"fullName": "A"}` → 422 `details.fullName`; `{}` → 422).
  - `test_expired_session_is_401` (set `expires_at` in the past via DB).
- [ ] **Step 2:** `pytest tests/test_auth.py -v` → FAIL.
- [ ] **Step 3:** Implement. Login uses `verify_password` even when the user is missing (compare against a fixed dummy hash) so timing doesn't reveal existing emails.
- [ ] **Step 4:** `pytest tests/test_auth.py -v` → all pass.
- [ ] **Step 5:** Commit `feat(backend): registration, login, sessions, profile`.

### Task 4: Workspaces and membership

**Files:**
- Create: `backend/app/access.py`, `backend/app/routers/workspaces.py`; extend `schemas.py` (`WorkspaceOut`, `MyMembership`, `MemberOut`, `CreateWorkspaceIn`, `UpdateWorkspaceIn`, `JoinWorkspaceIn`, `UpdateMyMembershipIn`)
- Test: `backend/tests/test_workspaces.py`

**Interfaces:**
- Produces:
  - `access.get_access(db, user, workspace_id: str, *, write: bool = False, lock: bool = False) -> tuple[models.Workspace, models.Membership]` — 404 for non-members, `read_only()` 403 for observers when `write`, `SELECT … FOR UPDATE` on the workspace when `lock`.
  - `access.seats_taken(db, workspace_id) -> int`, `access.seat_member_ids(db, workspace_id) -> set[str]` (owner+member user ids) — reused by Tasks 5 and 6.
  - `workspaces.workspace_out(db, ws, user) -> WorkspaceOut` (fills `memberCount`, `maxMembers=6`, `sprints` with currentSprint guaranteed last, `myMembership`).
- Rules (mock.js `createWorkspace`, `joinWorkspace`, `updateWorkspace`, `updateMyMembership`): instructors can't create (403 `FORBIDDEN`); invite code generated with uniqueness retry; join is case-insensitive, re-join returns 200; instructor joins as `observer` with `projectRole: null` and takes no seat; student join requires `projectRole`; `currentSprint` change appends to `sprints` (re-opened label moves to the end).

- [ ] **Step 1: Failing tests:**
  - `test_create_workspace_owner_and_invite_code` (201, code matches `^TP-[A-HJ-NP-Z2-9]{4}$`, `myMembership.memberRole == "owner"`, `sprints == ["Sprint 1"]`).
  - `test_instructor_cannot_create_workspace_403`.
  - `test_join_case_insensitive_and_rejoin_is_200`.
  - `test_join_unknown_code_404_invite_not_found`.
  - `test_seventh_student_gets_409_workspace_full_instructor_still_joins_as_observer`.
  - `test_concurrent_joins_do_not_exceed_six_seats`: workspace with 5 seats, two threads each with their own `TestClient` join simultaneously → status codes sorted `[200, 409]`, `memberCount == 6`.
  - `test_non_member_gets_404_for_get_members_patch`.
  - `test_observer_cannot_patch_workspace_403_read_only_observer`.
  - `test_sprint_change_appends_history` (`Sprint 1` → `Sprint 2` → `Sprint 1` gives `["Sprint 2", "Sprint 1"]`).
  - `test_list_workspaces_only_mine`.
- [ ] **Step 2:** `pytest tests/test_workspaces.py -v` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pytest tests/test_workspaces.py -v` → all pass.
- [ ] **Step 5:** Commit `feat(backend): workspaces, invite codes, membership`.

### Task 5: Tasks with RACI validation

**Files:**
- Create: `backend/app/routers/tasks.py`; extend `schemas.py` (`RaciIn/Out`, `TaskIn`, `TaskPatch`, `TaskOut`)
- Test: `backend/tests/test_tasks.py`

**Interfaces:**
- Consumes: `get_access`, `seat_member_ids`.
- Produces: `tasks.validate_raci(raci: RaciIn, seat_ids: set[str]) -> None` raising `validation({"raci": msg})` with the four messages from mock.js `validateTaskFields`.
- Rules: `TaskPatch` applies only `model_fields_set`; `raci` replaced as a whole; `completedAt` set when status becomes `done`, cleared when it leaves; `updatedAt` always bumped; list ordered by `createdAt` asc; task of another workspace → 404 `NOT_FOUND`.

- [ ] **Step 1: Failing tests:**
  - `test_create_task_defaults` (status `todo`, priority `medium`, description `""`, `completedAt is None`).
  - `test_create_requires_title_due_date_raci` (each missing → 422 with that key in `details`).
  - `test_invalid_calendar_date_422` (`"2026-02-30"`).
  - `test_wrong_types_422_contract_shape` (`{"title": 5}` → 422 `VALIDATION_ERROR`, body has `error`, no `detail`).
  - `test_raci_observer_as_responsible_422`, `test_raci_duplicate_consulted_422`, `test_raci_non_member_informed_422`.
  - `test_patch_status_done_sets_and_clears_completed_at`.
  - `test_patch_empty_body_422`.
  - `test_observer_cannot_create_update_delete_403`.
  - `test_delete_then_404`, `test_task_from_other_workspace_404`.
- [ ] **Step 2:** `pytest tests/test_tasks.py -v` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pytest tests/test_tasks.py -v` → all pass.
- [ ] **Step 5:** Commit `feat(backend): tasks with RACI rules`.

### Task 6: Peer reviews

**Files:**
- Create: `backend/app/routers/peer_reviews.py`; extend `schemas.py` (`PeerReviewIn`, `PeerReviewOut` — **no `reviewerId`**, `PeerReviewSummaryOut`)
- Test: `backend/tests/test_peer_reviews.py`

**Interfaces:**
- Consumes: `get_access`, `seat_member_ids`.
- Rules (mock.js `submitPeerReview`, `listMyPeerReviews`, `getPeerReviewSummary`): sprint defaults to `currentSprint`; other sprint → 422 `SPRINT_CLOSED`; self → 422 `SELF_REVIEW`; reviewee must be a seat member → 422 `VALIDATION_ERROR details.revieweeId`; duplicate → 409 `ALREADY_REVIEWED` (catch the unique-constraint `IntegrityError` too); ratings are strict ints 1–5 (`StrictInt`); summary averages rounded to 2 decimals, `null` when no reviews, `givenCount` per member, `comments` only for observers.

- [ ] **Step 1: Failing tests:**
  - `test_submit_and_list_mine` (201; `listMine` returns it; no `reviewerId` anywhere in the JSON text).
  - `test_self_review_422`, `test_duplicate_409`, `test_closed_sprint_422_sprint_closed`.
  - `test_rating_out_of_range_or_string_422` (`6`, `0`, `"5"`).
  - `test_observer_cannot_submit_403`.
  - `test_summary_student_vs_observer` (student: `comments == []`; observer: one comment per review; no `reviewerId`).
  - `test_summary_averages_and_given_count` (ratings 4,4,5 → `average == 4.33`; reviewer's `givenCount == 1`; member without reviews has `average is None`).
  - `test_summary_for_past_sprint_via_query`.
- [ ] **Step 2:** `pytest tests/test_peer_reviews.py -v` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `pytest tests/test_peer_reviews.py -v` → all pass.
- [ ] **Step 5:** Commit `feat(backend): anonymous peer reviews per sprint`.

### Task 7: Deadline reminder job

**Files:**
- Create: `backend/app/reminders.py`; modify `backend/app/main.py` (start/stop scheduler in lifespan when `reminders_enabled`)
- Test: `backend/tests/test_reminders.py`

**Interfaces:**
- Produces:
  - `reminders.due_reminders(db, today: date) -> list[tuple[models.Task, models.User]]`: tasks with `status != 'done'` and `due_date == today + 1 day`, responsible user has `email_reminders = true`, responsible is a seat member (not observer), and no `ReminderLog(task_id, user_id, sent_on=today)`.
  - `reminders.send_email(settings, to: str, subject: str, body: str) -> None`: `smtplib` with STARTTLS when `smtp_host` set; otherwise logs `"[reminder] to=… subject=…"` at INFO.
  - `reminders.run_once(db, settings, today: date) -> int` — sends, inserts `ReminderLog` rows in the same transaction, returns count.
  - "today" = `datetime.now(ZoneInfo(settings.reminder_timezone)).date()`.
- Subject: `TaskPulse: "<task title>" is due tomorrow`; body names the workspace and the due date.

- [ ] **Step 1: Failing tests:**
  - `test_reminds_responsible_for_task_due_tomorrow` (count 1; captured log/mail has the R user's email).
  - `test_skips_done_overdue_far_future_and_opted_out` (count 0 for each).
  - `test_second_run_same_day_sends_nothing` (Review Focus 5).
  - `test_next_day_can_remind_again_if_still_due_tomorrow` (due date moved; new `today`).
- [ ] **Step 2:** `pytest tests/test_reminders.py -v` → FAIL.
- [ ] **Step 3:** Implement (monkeypatch `send_email` in tests).
- [ ] **Step 4:** `pytest tests/test_reminders.py -v` → all pass.
- [ ] **Step 5:** Commit `feat(backend): hourly deadline reminder job`.

### Task 8: Contract conformance

**Files:**
- Modify: `backend/app/main.py` (load the YAML at `settings.contract_path` once at startup; serve it as JSON at `GET /api/v1/openapi.json`; Swagger UI at `/api/v1/docs` pointing to it). Task 10's Dockerfile copies `docs/openapi.yaml` into the image and sets `CONTRACT_PATH`.
- Test: `backend/tests/test_contract.py`

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Failing tests:**
  - `test_every_contract_operation_has_a_route` and `test_no_undocumented_routes`: set of `(METHOD, path)` from `openapi.yaml` == set from `app.routes` under `/api/v1` (excluding `openapi.json`, `docs`).
  - `test_schemathesis_conformance`: `schemathesis.openapi.from_path("../docs/openapi.yaml")`, `base_url` from the ASGI app, auth header from a fixture user that owns a workspace; checks: `not_a_server_error`, `status_code_conformance`, `content_type_conformance`, `response_schema_conformance`; `max_examples=25` per operation.
- [ ] **Step 2:** `pytest tests/test_contract.py -v` → expect failures that reveal mismatches.
- [ ] **Step 3:** Fix the **backend** to match the contract. If the contract itself is wrong, stop and report — do not silently edit `openapi.yaml`.
- [ ] **Step 4:** `pytest -v` (whole suite) → all pass.
- [ ] **Step 5:** Commit `test(backend): contract conformance via schemathesis`.

### Task 9: Frontend against the real backend + demo seed + e2e in repo

**Files:**
- Create: `js/runtime-config.js` (`window.TASKPULSE_RUNTIME = null;`), `backend/app/seed.py`, `e2e/run.js`, `e2e/package.json`
- Modify: `index.html` (load `js/runtime-config.js` before `js/config.js`), `js/config.js` (if `window.TASKPULSE_RUNTIME` is an object, copy `apiMode`/`apiBaseUrl`; URL params still win)

**Interfaces:**
- Produces: `python -m app.seed` creates exactly the mock.js demo data (same ids `u_demo_*`, `ws_demo`, `t_demo_1..7`, invite `TP-DEMO`, password `demo1234`); exits with code 1 and message when `APP_ENV=production`.
- `e2e/run.js`: the scratch e2e/validation/should suites merged; env `TARGET=mock|http`, `BASE_URL` (http: page URL `http://127.0.0.1:8000/` served by `python -m http.server` + `?api=http&base=http://127.0.0.1:8001/api/v1`); in http mode login goes through the form with seeded credentials, and mock-only steps (`Reset demo data`, `api.resetData`) are skipped.

- [ ] **Step 1:** Write `e2e/run.js` from the scratch suites; run `TARGET=mock node e2e/run.js` → all pass (baseline).
- [ ] **Step 2:** Start backend on a fresh DB (`alembic upgrade head && python -m app.seed && uvicorn app.main:app --port 8001`, `CORS_ORIGINS=["http://127.0.0.1:8000"]`), run `TARGET=http node e2e/run.js` → expect FAILs that show integration gaps.
- [ ] **Step 3:** Fix gaps (backend first; frontend only if the frontend violates the contract).
- [ ] **Step 4:** `TARGET=http node e2e/run.js` and `TARGET=mock node e2e/run.js` → all pass.
- [ ] **Step 5:** Commit `feat: run the frontend against the FastAPI backend`.

### Task 10: VPS deployment files

**Files:**
- Create: `backend/Dockerfile`, `deploy/docker-compose.yml`, `deploy/Caddyfile`, `deploy/.env.example`
- Modify: `README.md` (sections "Backend: local run", "Deploy to a VPS"), `docs/tsis9-worklog.md` (new rows)

**Interfaces:**
- `Dockerfile` (build context = repo root): `python:3.13-slim`, non-root user, `pip install -r backend/requirements.txt`, copy `backend/` to `/app` and `docs/openapi.yaml` to `/app/openapi.yaml`, `ENV CONTRACT_PATH=/app/openapi.yaml`, entrypoint `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers 1 --proxy-headers`.
- `docker-compose.yml`: `db` (`postgres:16-alpine`, named volume, healthcheck `pg_isready`), `api` (build `..` with `backend/Dockerfile`, `env_file: .env`, `depends_on: db: condition: service_healthy`, not published), `caddy` (`caddy:2-alpine`, ports 80/443, mounts repo root read-only as `/srv`, `Caddyfile`, volumes `caddy_data`, `caddy_config`).
- `Caddyfile`: `{$DOMAIN}` site; `handle /api/*` → `reverse_proxy api:8000`; `handle /js/runtime-config.js` → `respond "window.TASKPULSE_RUNTIME={apiMode:'http',apiBaseUrl:'/api/v1'};" 200` with `Content-Type application/javascript`; everything else `root * /srv` + `file_server`, and deny `/backend/*`, `/deploy/*`, `/.git/*`, `/e2e/*` (respond 404).
- `.env.example`: `DOMAIN`, `POSTGRES_PASSWORD`, `DATABASE_URL=postgresql+psycopg://taskpulse:${POSTGRES_PASSWORD}@db:5432/taskpulse`, `APP_ENV=production`, `REMINDER_TIMEZONE=Asia/Almaty`, `SMTP_*` (empty) — values are placeholders only.

- [ ] **Step 1:** Write the files.
- [ ] **Step 2:** Verify syntax here (no Docker daemon in this environment): `docker compose -f deploy/docker-compose.yml --env-file deploy/.env.example config` → exits 0; `docker run`-free Caddyfile check is skipped — note it in README as "validated on first VPS start with `docker compose logs caddy`".
- [ ] **Step 3:** Verify the production command path locally without Docker: `APP_ENV=production alembic upgrade head && uvicorn app.main:app --workers 1` starts, `curl /api/v1/openapi.json` → 200, `python -m app.seed` → refuses.
- [ ] **Step 4:** README: VPS steps (`git clone`, `cp deploy/.env.example deploy/.env`, edit, `docker compose -f deploy/docker-compose.yml up -d --build`, DNS A-record before first start, how to read logs, how to back up the volume with `pg_dump`).
- [ ] **Step 5:** Commit `chore: docker compose + caddy deployment for a VPS`.
