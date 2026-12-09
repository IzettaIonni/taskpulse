# Эксплуатация TaskPulse на VPS

Всё запускается из каталога репозитория на сервере (`/home/deploy/taskpulse`), команды `docker compose` — из `deploy/`.

## Резервные копии

`deploy/backup.sh` снимает дамп базы из контейнера `db` (`pg_dump`, сжатый gzip) в `deploy/backups/` и оставляет 7 последних копий (`KEEP=14` — больше). Каталог `deploy/backups/` не попадает в git.

```bash
deploy/backup.sh
```

Ежедневная копия через cron (`crontab -e` под пользователем `deploy`):

```cron
17 3 * * * /home/deploy/taskpulse/deploy/backup.sh >> /home/deploy/taskpulse/deploy/backups/backup.log 2>&1
```

Копии лежат на том же диске, что и база: от ошибки или неудачной миграции они спасают, от потери сервера — нет. Время от времени забирайте свежую копию к себе:

```bash
scp deploy@45.8.145.71:taskpulse/deploy/backups/taskpulse-*.sql.gz ~/Backups/
```

### Восстановление

```bash
deploy/restore.sh deploy/backups/taskpulse-20261208-031700.sql.gz
```

Скрипт спросит подтверждение (нужно ввести `restore`), остановит API, восстановит базу одной транзакцией (при ошибке база остаётся прежней) и запустит API снова. Все данные заменяются содержимым копии.

## Демо-аккаунты

Для сдачи и показа на сервере включён демо-режим: на экране входа есть кнопки «Try the demo» (две учебные команды, закрытый Sprint 1 с peer review, текущий Sprint 2). Данные — `backend/app/demo.py`, пароль у всех демо-аккаунтов общий и опубликован.

Включить (один раз):

```bash
echo 'DEMO_ENABLED=true' >> deploy/.env            # или поменять false на true
docker compose up -d api                            # api перечитывает .env
docker compose exec -T api python -m app.seed --demo-refresh
```

Каждую ночь посетители «ломают» демо, поэтому оно пересоздаётся по cron пользователя `deploy`:

```
47 4 * * * cd /home/deploy/taskpulse/deploy && docker compose exec -T api python -m app.seed --demo-refresh >> backups/demo-refresh.log 2>&1
```

`--demo-refresh` удаляет только демо-аккаунты (`*@demo.test`), команды `ws_demo`/`ws_demo2` и команды, которые создали демо-аккаунты, и вставляет данные заново; остальные пользователи и команды не трогаются. Чтобы это было безопасно, на демо-сервере демо-аккаунт не может сменить имя, сбросить пароль и вступить в чужую команду (`403 DEMO_ACCOUNT`, правило 13 в `docs/API_CONTRACT.md`). Без `DEMO_ENABLED=true` команда в production отказывается работать, а `GET /api/v1/demo` отвечает 404.

## Обновление

```bash
deploy/update.sh
```

Скрипт делает копию базы (если она запущена; `SKIP_BACKUP=1` — без копии), `git pull --ff-only`, пересобирает API и перезапускает изменившиеся контейнеры. Миграции применяются при старте API. Затем ждёт, пока API станет `healthy`, и проверяет, что Caddy отдаёт фронтенд и `/api`. При сбое печатает последние строки лога API и выходит с ненулевым кодом.

Healthcheck API в `docker-compose.yml` — запрос к `/api/v1/openapi.json` изнутри контейнера. Caddy стартует только после того, как API здоров.

## Общий edge Caddy

Порты 80/443 на сервере занимает общий Caddy (`/home/deploy/edge`, не в этом репозитории). Он проксирует домен проекта на `taskpulse:80` в Docker-сети `edge`. Пример его конфигурации — [`edge/Caddyfile.example`](edge/Caddyfile.example).

Caddy этого проекта доверяет `X-Forwarded-For` только от адресов из частных сетей (то есть от edge Caddy). Благодаря этому API видит настоящий IP клиента, а ограничение попыток входа считается по нему.

## Сброс пароля без SMTP

Пока `SMTP_HOST` пуст, письма не отправляются, а ссылка сброса пароля пишется в лог API:

```bash
docker compose logs api | grep password-reset
```
