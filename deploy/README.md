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
