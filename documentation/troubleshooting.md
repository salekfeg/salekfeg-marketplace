# Troubleshooting (local development)

Quick fix: powershell -ExecutionPolicy Bypass -File infrastructure\ensure-db.ps1

## The API says "Database is unavailable", or Prisma cannot log in

Seen on 2026-12-10, after Docker Desktop restarted: the Postgres container was running (and healthy)
but was not publishing its port to Windows, so nothing outside Docker could reach it.

Check:

    docker port salekfeg-postgres

It should print `5432/tcp -> 127.0.0.1:5432`. If it prints nothing, the port is not published.

Fix (from the infrastructure folder). This keeps all the data, which lives in the named volume
`salekfeg_salekfeg_pgdata`:

    cd infrastructure
    docker compose up -d --force-recreate postgres

Then check: `curl.exe -s http://localhost:4000/health` should answer `"database":"up"`.

## Never run these unless you mean to wipe your local data

- `docker compose down -v` (the -v deletes the data volume)
- `docker volume prune`
- `pnpm --filter api exec prisma migrate reset`