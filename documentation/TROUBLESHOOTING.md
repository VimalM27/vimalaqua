# Troubleshooting

**`docker compose up` says a variable is required** – run `.\scripts\init-env.ps1` first (creates `.env`).

**Port already in use** – change `HTTP_PORT` in `.env` (e.g. 8080) and use `http://console.localhost:8080`; app URLs follow automatically. For 5433/9000/9001/3000/3001/9090/8081 edit the `ports:` entries in `docker-compose.yml`.

**`console.localhost` does not open** – Chrome/Edge/Firefox resolve `*.localhost` automatically. Other tools may not; add `127.0.0.1 console.localhost` to `C:\Windows\System32\drivers\etc\hosts`. Deployed apps use `<slug>.apps.localhost` and have the same requirement.

**Backend unhealthy** – `docker compose logs backend`. “Unsafe configuration” means a secret in `.env` is still `CHANGE_ME` or too short. Connection errors mean postgres/minio/redis are not healthy yet: `docker compose ps`.

**Deployment stuck in `pending`** – the worker is not consuming: `docker compose logs worker`. Check Redis health and that `docker-proxy-worker` is running.

**Build fails with “Cannot connect to the Docker daemon”** – Docker Desktop not running, or the proxy cannot see the socket. Check `docker compose logs docker-proxy-worker`.

**Build fails on `npm install`** – native modules need install scripts; set `NPM_IGNORE_SCRIPTS=false` in `.env` (weaker security) or choose pure-JS dependencies. Out-of-memory builds: raise `BUILD_MEMORY_MB`, raise the WSL memory limit.

**App stays `deploying` then fails “Health check failed”** – the app must listen on `0.0.0.0` and the runtime's port (Node: `process.env.PORT`=3000, Flask: gunicorn 5000 is automatic, static/React: nginx 8080). The deployment log shows the last container output. The root filesystem is read-only: write only to `/tmp`.

**App deployed but URL returns 404** – Traefik has not seen the container: `docker compose logs traefik`, and check `docker compose logs docker-proxy-traefik`. The container must be on `unifiedcloud_apps`.

**Signed download link fails** – links point to `localhost:9000`; the MinIO port must be reachable from the browser (published by default).

**node-exporter fails to start** – on some Docker Desktop versions remove `,rslave` from its volume in `docker-compose.yml`. Without it the admin monitoring page falls back to backend-container figures (labelled as such).

**Grafana shows no data** – Prometheus profile must be running (`COMPOSE_PROFILES=monitoring`), give it a minute. The dashboard is provisioned automatically as “UnifiedCloud Overview”.

**Reset everything** – `docker compose down -v` deletes all volumes (databases, files, metrics).

**Out of memory on 8 GB** – set `COMPOSE_PROFILES=` (no monitoring), lower `APP_MEMORY_MB`, keep Docker Desktop at 3–4 GB.
