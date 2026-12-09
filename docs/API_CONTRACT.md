# TaskPulse — API Contract (v1)

Формальная спецификация: [`openapi.yaml`](openapi.yaml). Её можно открыть в https://editor.swagger.io.
В этом документе описаны правила, которых не видно из схемы, и объяснение, почему они такие.

Базовый URL: `/api/v1`. Формат JSON. Авторизация: `Authorization: Bearer <token>`.

## 1. Объём

| Фича из Project Charter | Приоритет | Эндпоинты |
|---|---|---|
| User Auth & Profiles | Must | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET/PATCH /me` |
| Group Workspace Creation | Must | `GET/POST /workspaces`, `POST /workspaces/join`, `GET/PATCH /workspaces/{id}`, `GET /workspaces/{id}/members`, `PATCH /workspaces/{id}/members/me` |
| Kanban Task Board | Must | `GET/POST /workspaces/{id}/tasks`, `PATCH/DELETE /workspaces/{id}/tasks/{taskId}` |
| RACI Role Assignment | Must | поле `raci` у задачи |
| Due Date & Deadline Highlight | Must | поле `dueDate` у задачи; подсветка просрочки считается на клиенте |
| Peer Review Module | Should | `POST /peer-reviews`, `GET /peer-reviews/mine`, `GET /peer-reviews/summary` |
| Instructor Monitoring View | Should | отдельных эндпоинтов нет: роль `observer` и те же GET-запросы |
| Automated Reminders | Should | поле `emailReminders` в `GET/PATCH /me` + фоновая задача бэкенда (см. §3, п. 10) |

Вне контракта по Charter (Out of Scope): ICS, вложения, интеграция с GitHub, шаблоны, мобильное приложение.

## 2. Роли и права

Два независимых уровня:

- **`accountRole`** (аккаунт): `student` или `instructor`. Задаётся при регистрации.
- **`memberRole`** (в конкретном workspace): `owner` (создатель), `member` (вступивший студент), `observer` (преподаватель).
- **`projectRole`** (роль в команде, только для информации): `PM | DEV | UX | QA | OTHER`. У observer это `null`.

| Действие | owner | member | observer |
|---|:-:|:-:|:-:|
| Видеть workspace, участников, задачи | ✅ | ✅ | ✅ |
| Создавать, менять, удалять задачи | ✅ | ✅ | ❌ `READ_ONLY_OBSERVER` |
| Менять name / currentSprint workspace | ✅ | ✅ | ❌ |
| Оставлять peer review | ✅ | ✅ | ❌ |
| Видеть анонимные комментарии peer review | ❌ | ❌ | ✅ |

Создать workspace может только `student` (`FORBIDDEN` для instructor).

**Чужой workspace = 404, а не 403.** Не-участник не должен узнать даже о том, что workspace существует.

## 3. Бизнес-правила (сервер обязан их проверять, клиенту не доверяет)

1. **Места в команде:** `maxMembers = 6`. Считаются owner и members, observers места не занимают. 7-й студент получает `409 WORKSPACE_FULL`. Минимум в 2 человека (из Charter) — это рекомендация, а не блокировка: группа собирается постепенно.
2. **Invite code:** формат `TP-XXXX`, алфавит без похожих символов (`ABCDEFGHJKLMNPQRSTUVWXYZ23456789`), уникален, при вводе нечувствителен к регистру. Генерирует только сервер.
3. **Повторный join** в свой же workspace — не ошибка: `200` и workspace.
4. **RACI:** ровно один R и ровно один A. Все id (R, A, C, I) должны быть owner/member этого workspace. Observer не может быть исполнителем. Дубликаты в C/I запрещены. Нарушение даёт `422 VALIDATION_ERROR`, в `details` поле `raci`.
5. **dueDate обязателен** (Must-фича из Charter). Формат `YYYY-MM-DD`, в прошлом допустим: просроченная задача остаётся валидной.
6. **completedAt** ставит сервер при переходе в `done` и сбрасывает при выходе из `done`. Клиент его не присылает. Это пригодится для burndown/burnup и ICS (§6).
7. **Удаление участника из workspace** в MVP не предусмотрено. Если оно появится, задачи, где он R/A, нужно переназначить.
8. **Peer review:**
   - себя оценить нельзя: `422 SELF_REVIEW`;
   - только одна оценка на пару (reviewer → reviewee) за спринт: `409 ALREADY_REVIEWED`;
   - оценки неизменяемы;
   - reviewee — owner/member этого workspace;
   - `sprint` по умолчанию равен `workspace.currentSprint`;
   - отзыв можно оставить **только за текущий спринт**, прошлые закрыты: `422 SPRINT_CLOSED`. Читать прошлые спринты можно (`?sprint=`);
   - в `summary` никогда нет reviewer id. Студенты видят только средние, observer видит ещё и комментарии;
   - `givenCount` в summary — сколько отзывов участник *сдал* (ожидается «размер команды − 1»). Это счётчик для инструктора, а не информация о том, кто кого оценил.
9. **История спринтов:** `workspace.sprints` — все метки спринтов по порядку, последняя равна `currentSprint`. Смена `currentSprint` через `PATCH /workspaces/{id}` добавляет новую метку и закрывает предыдущую для отзывов.
10. **Напоминания о дедлайнах (Should):**
    - **Бэкенд (фоновая задача, раз в час):** задачи со `status != done` и `dueDate` = завтра → одно письмо R-исполнителю, если у него `emailReminders = true`. Не больше одного письма на задачу в сутки. Observer писем не получает.
    - **Фронтенд:** колокольчик показывает задачи, где пользователь — R (просрочено или срок < 24 ч). Опционально — уведомления браузера, пока вкладка открыта. Настройка `emailReminders` в профиле.
11. **WIP-лимиты (v1.2):** `workspace.wipLimits = {todo, in_progress, review}`, каждое значение — целое 1–50 или `null` (нет лимита); `done` не ограничивается. Задаётся через `PATCH /workspaces/{id}` (owner/member): меняются только переданные колонки, `null` снимает лимит. Задача не может *войти* в колонку, где уже `limit` задач: создание или перемещение → `409 WIP_LIMIT_REACHED`. Перемещение внутри колонки и из неё разрешено всегда; лимит можно поставить ниже текущего числа карточек — существующие остаются.
12. **Сброс пароля (v1.2):** `POST /auth/password-reset {email}` всегда отвечает `204`, есть такой аккаунт или нет (нельзя узнать, какие email зарегистрированы); письмо уходит после ответа, чтобы время ответа тоже ничего не выдавало. Ссылка `<origin>/#/reset/<token>`: токен — 32 случайных байта, в БД только `sha256`, живёт 60 минут, одноразовый. `POST /auth/password-reset/confirm {token, newPassword}` → `204`, все сессии пользователя отзываются, остальные его ссылки сброса гаснут. Негодный, использованный или просроченный токен → `422 INVALID_RESET_TOKEN`; слишком короткий пароль → `422 VALIDATION_ERROR` и токен не сгорает. Не больше 3 писем на (IP, email) за 15 минут, лишние запросы молча игнорируются. Без SMTP ссылка пишется в лог api.
13. **Демо-сервер (v1.3):** при `DEMO_ENABLED=true` открытый `GET /demo` отдаёт демо-аккаунты (`backend/app/demo.py`) и их общий пароль; без флага — `404`. Демо-данные заменяет `python -m app.seed --demo-refresh` (на сервере — каждую ночь): удаляются только демо-аккаунты, демо-команды и команды, созданные демо-аккаунтами. Поэтому демо-аккаунт не может сменить имя (`PATCH /me` с `fullName`) и вступить в команду вне демо (`POST /workspaces/join`) → `403 DEMO_ACCOUNT`, а сброс пароля для него ничего не отправляет (ответ всё равно `204`).

## 4. Ошибки

Всегда одинаковый формат:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Title is required", "details": { "title": "Required" } } }
```

| HTTP | code | Когда |
|---|---|---|
| 401 | `UNAUTHORIZED` | нет токена или он истёк → клиент выкидывает на экран входа |
| 401 | `INVALID_CREDENTIALS` | неверный email/пароль (не уточняем, что именно неверно) |
| 403 | `FORBIDDEN`, `READ_ONLY_OBSERVER`, `DEMO_ACCOUNT` | нет прав; `DEMO_ACCOUNT` — общий демо-аккаунт на демо-сервере (v1.3, правило 13) |
| 404 | `NOT_FOUND`, `INVITE_NOT_FOUND` | нет ресурса или пользователь не участник |
| 409 | `EMAIL_TAKEN`, `WORKSPACE_FULL`, `ALREADY_REVIEWED`, `WIP_LIMIT_REACHED` | конфликт состояния |
| 405 | `METHOD_NOT_ALLOWED` | метод не поддерживается для этого пути (v1.2; раньше код был `NOT_FOUND`) |
| 422 | `VALIDATION_ERROR`, `SELF_REVIEW`, `SPRINT_CLOSED`, `INVALID_RESET_TOKEN` | неверные данные, закрытый спринт или негодная ссылка сброса пароля. Тело не JSON → ключ `_` в `details` |
| 429 | `TOO_MANY_ATTEMPTS` | 5 неудачных входов с одного IP для одного email за 15 минут (v1.2); заголовок `Retry-After` в секундах |
| 500 | `INTERNAL_ERROR` | ошибка сервера |

`message` показывается пользователю как есть, поэтому в нём не должно быть stack trace и SQL.

## 5. Как фронтенд использует контракт

- Весь UI вызывает только объект `api` (`js/api/`). Методы один к одному соответствуют эндпоинтам (таблица ниже).
- `js/config.js` → `apiMode`:
  - `mock`: `MockApi` хранит данные в localStorage этого браузера и проверяет **те же правила** §3. Это эталон поведения для бэкенда;
  - `http`: `HttpApi` ходит на `apiBaseUrl`.
- Можно переключить без правки файла: `index.html?api=http&base=http://localhost:8080/api/v1`.

| Метод `api` | Эндпоинт |
|---|---|
| `register(input)` | `POST /auth/register` |
| `login(input)` | `POST /auth/login` |
| `logout()` | `POST /auth/logout` |
| `getMe()` / `updateMe(input)` | `GET` / `PATCH /me` |
| `listWorkspaces()` / `createWorkspace(input)` | `GET` / `POST /workspaces` |
| `joinWorkspace(input)` | `POST /workspaces/join` |
| `getWorkspace(id)` / `updateWorkspace(id, patch)` | `GET` / `PATCH /workspaces/{id}` |
| `listMembers(id)` | `GET /workspaces/{id}/members` |
| `updateMyMembership(id, input)` | `PATCH /workspaces/{id}/members/me` |
| `listTasks(id)` / `createTask(id, input)` | `GET` / `POST /workspaces/{id}/tasks` |
| `updateTask(id, taskId, patch)` / `deleteTask(id, taskId)` | `PATCH` / `DELETE /workspaces/{id}/tasks/{taskId}` |
| `submitPeerReview(id, input)` | `POST /workspaces/{id}/peer-reviews` |
| `listMyPeerReviews(id, sprint?)` | `GET /workspaces/{id}/peer-reviews/mine` |
| `getPeerReviewSummary(id, sprint?)` | `GET /workspaces/{id}/peer-reviews/summary` |

CORS: бэкенд должен разрешить origin фронтенда, методы `GET, POST, PATCH, DELETE` и заголовки `Authorization, Content-Type`.

## 6. Точки расширения (заложены, но не реализованы)

| Что | Как добавить, не ломая v1 |
|---|---|
| **ICS** (Out of Scope) | Формула уже есть на клиенте за флагом `features.ics`. На сервере: `GET /workspaces/{id}/contribution`, данные — `completedAt` + `raci` + reviews |
| **University SSO** | Новый `POST /auth/sso/callback`, возвращает тот же `Session` |
| **Вложения** | `POST /workspaces/{id}/tasks/{taskId}/attachments` (multipart), поле `attachments` у Task |
| **Пагинация / фильтры** | query-параметры `?status=&limit=&cursor=` у `GET /tasks`, по умолчанию отдавать всё |
| **Конкурентные правки** | `ETag` / `If-Match` по `updatedAt` у `PATCH /tasks` → `412` |
| **Realtime-доска** | WebSocket/SSE-канал событий `task.created/updated/deleted`. REST остаётся источником правды |
| **Удаление участников** | `DELETE /workspaces/{id}/members/{userId}` (owner) с переназначением R/A |

Правило версионирования: в v1 можно только **добавлять** необязательные поля и новые эндпоинты. Удаление или переименование полей — это `/api/v2`.

## 7. История изменений

| Версия | Изменения (все обратно совместимы) |
|---|---|
| 1.0.0 | Первая версия: auth, workspaces, tasks + RACI, peer reviews |
| 1.1.0 | Should-фичи: `User.emailReminders` и `PATCH /me` с частичным обновлением; `Workspace.sprints`; `givenCount` в peer review summary; новый код ошибки `SPRINT_CLOSED` |
| 1.2.0 | `Workspace.wipLimits` и его изменение через `PATCH /workspaces/{id}`; код `409 WIP_LIMIT_REACHED` (правило 11). `429 TOO_MANY_ATTEMPTS` на `/auth/login`; `405` теперь с кодом `METHOD_NOT_ALLOWED`; ключ `_` в `details` для тела, которое не JSON. Сброс пароля: `POST /auth/password-reset`, `POST /auth/password-reset/confirm`, код `INVALID_RESET_TOKEN` (правило 12) |
| 1.3.0 | `GET /demo` (без авторизации) и код `403 DEMO_ACCOUNT` на `PATCH /me` и `POST /workspaces/join` для демо-сервера (правило 13) |
