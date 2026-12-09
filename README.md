# TaskPulse — MVP

Веб-приложение для групповых университетских проектов: Kanban-доска с RACI-ролями, дедлайнами и peer review в конце спринта.
Проект PjM 101 (IT Project Management), Group 11.

## Запуск

### Только фронтенд (mock)

Сборка не нужна. Откройте `index.html` в браузере. Работает **mock-бэкенд**: данные хранятся в localStorage этого браузера. Демо-аккаунты показаны на экране входа, пароль `demo1234`.

### Фронтенд + настоящий бэкенд (FastAPI + PostgreSQL)

Нужны Python 3.13 и PostgreSQL 16.

```bash
cd backend
pip install -r requirements-dev.txt
export DATABASE_URL=postgresql+psycopg://postgres@localhost:5432/taskpulse
alembic upgrade head
python -m app.seed            # демо-данные, как в mock (в production не запускается)
CORS_ORIGINS='["http://127.0.0.1:8000"]' uvicorn app.main:app --port 8001
```

Фронтенд: `python -m http.server 8000` в корне репозитория, затем
`http://127.0.0.1:8000/index.html?api=http&base=http://127.0.0.1:8001/api/v1`.

Контракт и Swagger UI бэкенда: `/api/v1/openapi.json`, `/api/v1/docs`.

### Тесты

```bash
cd backend && pytest                 # 75+ тестов: правила, ошибки, Schemathesis-проверка контракта
TARGET=mock node e2e/run.js          # браузерные e2e против mock
TARGET=http node e2e/run.js          # те же e2e против FastAPI (поднимает бэкенд на отдельной БД сам)
```

### Деплой

`deploy/`: Docker Compose (PostgreSQL + API + Caddy с автоматическим HTTPS). Caddy отдаёт фронтенд и проксирует `/api`, а через `js/runtime-config.js` переключает фронтенд на настоящий API. Настройки — в `deploy/.env` (шаблон `deploy/.env.example`).

На VPS сайт работает по адресам http://taskpulse.izettaioni.fvds.ru и https://45-8-145-71.sslip.io. На сервере включён демо-режим: на экране входа есть кнопки демо-аккаунтов, данные пересоздаются каждую ночь (`deploy/README.md`, «Демо-аккаунты»). Для fvds.ru HTTPS-сертификат пока не выдают: у Let's Encrypt исчерпан общий лимит на fvds.ru, а ZeroSSL этот домен не принимает. Запросы принимает общий Caddy сервера (`/home/deploy/edge`), у каждого проекта свой поддомен. Caddy из `deploy/` слушает обычный HTTP (`DOMAIN=:80`) в Docker-сети `edge` под именем `taskpulse`.

## Структура

```
index.html            точка входа
css/app.css           стили, дополняющие Tailwind
js/config.js          режим API (mock/http), URL бэкенда, feature flags
js/api/http.js        HttpApi: REST-клиент по контракту
js/api/mock.js        MockApi: бэкенд-имитация в браузере, проверяет те же правила
js/api/index.js       выбирает реализацию → window.api
js/ui/                UI по файлам: core, state, actions (auth, workspaces, tasks, peer), views/, shell (обращается только к window.api)
docs/openapi.yaml     контракт фронтенд ↔ бэкенд (OpenAPI 3.0, источник правды)
docs/API_CONTRACT.md  правила, роли, ошибки и точки расширения, объяснённые словами
docs/tsis9-worklog.md журнал работы (данные для TSIS 9)
js/runtime-config.js  переопределения при деплое (в репо null → mock)
backend/              FastAPI + SQLAlchemy + Alembic; app/routers — по ресурсу, app/access.py — права
backend/tests/        pytest (включая Schemathesis по docs/openapi.yaml)
e2e/                  браузерные тесты (Playwright), TARGET=mock|http
deploy/               docker-compose.yml, Caddyfile, .env.example
legacy/               исходный прототип v0 (один HTML-файл) для сравнения
```

## Объём (по Project Charter)

| Фича | Приоритет | Статус |
|---|---|---|
| User Auth & Profiles | Must | ✅ регистрация, вход по паролю, профиль |
| Group Workspace Creation | Must | ✅ создание, invite code, вступление, лимит 6 мест |
| Kanban Task Board | Must | ✅ 4 колонки, drag & drop, кнопки перемещения |
| RACI Role Assignment | Must | ✅ ровно один R и один A, C/I по желанию |
| Due Date & Deadline Highlight | Must | ✅ просрочка, < 24 ч, колокольчик |
| Peer Review Module | Should | ✅ анонимно, раз за спринт, без самооценки; история спринтов, прошлые закрыты для новых оценок |
| Instructor Monitoring View | Should | ✅ роль observer, только чтение; сводка «All Teams» с проблемными командами наверху; кто не сдал peer review |
| Automated Reminders | Should | ✅ фронтенд: колокольчик и плашка по моим (R) задачам, уведомления браузера, настройка email; бэкенд: ежечасная задача, письмо R-исполнителю за день до срока (SMTP в `deploy/.env`, без него — запись в лог) |
| ICS | Out of Scope | 🔒 код за флагом `features.ics`, выключен |

## Известные ограничения mock-режима

- Данные не синхронизируются между браузерами и устройствами. Для общей доски нужен бэкенд (`backend/`).
- Пароли в mock хранятся открытым текстом. Это допустимо только для локальной имитации.
- Tailwind подключён через CDN, поэтому нужен интернет.

## AI disclosure

Исходный прототип v0 (`legacy/`): **TODO — указать автора и использованные AI-инструменты.** Рефакторинг под API-слой, контракт (`docs/`), mock-бэкенд, бэкенд на FastAPI, тесты и файлы деплоя написаны с помощью Claude (Anthropic) по запросу участника команды. Решения о скоупе приняты по Project Charter команды.
