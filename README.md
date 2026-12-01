# TaskPulse — MVP

Веб-приложение для групповых университетских проектов: Kanban-доска с RACI-ролями, дедлайнами и peer review в конце спринта.
Проект PjM 101 (IT Project Management), Group 11.

## Запуск

Сборка не нужна. Откройте `index.html` в браузере. Для деплоя подойдёт любой статический хостинг (Vercel, GitHub Pages, Netlify): загрузите папку целиком.

По умолчанию работает **mock-бэкенд**: данные хранятся в localStorage этого браузера. Демо-аккаунты показаны на экране входа, пароль `demo1234`.

Чтобы подключить настоящий бэкенд:

```
index.html?api=http&base=https://your-backend.example.com/api/v1
```

или поменять `apiMode` в `js/config.js`.

## Структура

```
index.html            точка входа
css/app.css           стили, дополняющие Tailwind
js/config.js          режим API (mock/http), URL бэкенда, feature flags
js/api/http.js        HttpApi: REST-клиент по контракту
js/api/mock.js        MockApi: бэкенд-имитация в браузере, проверяет те же правила
js/api/index.js       выбирает реализацию → window.api
js/app.js             UI (обращается только к window.api)
docs/openapi.yaml     контракт фронтенд ↔ бэкенд (OpenAPI 3.0, источник правды)
docs/API_CONTRACT.md  правила, роли, ошибки и точки расширения, объяснённые словами
docs/tsis9-worklog.md журнал работы (данные для TSIS 9)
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
| Automated Reminders | Should | ✅ фронтенд: колокольчик и плашка по моим (R) задачам, уведомления браузера, настройка email. ⏳ отправка писем — фоновая задача бэкенда (контракт §3, п. 10) |
| ICS | Out of Scope | 🔒 код за флагом `features.ics`, выключен |

## Известные ограничения mock-режима

- Данные не синхронизируются между браузерами и устройствами. Для общей доски нужен бэкенд по контракту.
- Пароли в mock хранятся открытым текстом. Это допустимо только для локальной имитации.
- Tailwind подключён через CDN, поэтому нужен интернет.

## AI disclosure

Исходный прототип v0 (`legacy/`): **TODO — указать автора и использованные AI-инструменты.** Рефакторинг под API-слой, контракт (`docs/`) и mock-бэкенд написаны с помощью Claude (Anthropic) по запросу участника команды. Решения о скоупе приняты по Project Charter команды.
