# База данных и резервная копия

PostgreSQL работает в контейнере `db`. Данные сохраняются в томе `hospital_data`. При старте приложения Prisma применяет миграции и добавляет демонстрационные записи, если их ещё нет.

## Резервная копия

В терминале из папки проекта выполните

```bash
mkdir -p backups
docker compose exec -T db pg_dump -U supb -d supb_db -Fc > backups/supb_db.dump
```

## Восстановление в отдельную базу

Следующие команды создают отдельную базу для проверки копии. Имя должно быть свободным.

```bash
docker compose exec -T db createdb -U supb supb_restore
docker compose exec -T db pg_restore -U supb -d supb_restore < backups/supb_db.dump
docker compose exec -T db psql -U supb -d supb_restore -c "SELECT count(*) FROM patients;"
```

После проверки отдельную базу можно удалить командой `docker compose exec -T db dropdb -U supb supb_restore`. Основная база приложения продолжает использоваться независимо.

## SQL

Первая миграция создаёт таблицы и связи из схемы Prisma. Вторая добавляет проверки, функции и триггеры аудита, представления и права технических ролей. В базе предусмотрены представления истории, текущих госпитализаций и сводки обращений.
