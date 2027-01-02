# Architecture

## Control plane vs data plane

```
 Browser ──► Traefik :8000 ──► frontend (nginx) ──/api──► backend (control plane API)
                 │                                              │ PostgreSQL (platform DB)
                 │                                              │ Redis + BullMQ (jobs)
                 │                                              │ MinIO (via platform credentials)
                 │                                              │ userdb (provisioner only)
                 ▼                                              ▼
        tenant apps (Docker, network "apps")         worker ──► docker-proxy-worker ──► Docker
```

* **Control plane**: `backend` (REST API, auth, tenancy, quotas, audit) and `worker` (executes jobs). It decides *what is allowed*.
* **Data plane**: MinIO (files), `userdb` (tenant databases), Docker containers (apps/compute), Traefik (traffic).
* Only the **worker** talks to the Docker API, and only through `docker-socket-proxy`, which allows containers/images/networks/build but denies exec, volumes, swarm, secrets. Traefik has its own read-only proxy. The raw socket is mounted in the two proxy containers only.

## Networks
* `platform`: postgres, redis, minio, backend, frontend, prometheus, grafana, traefik.
* `unifiedcloud_apps`: tenant containers, plus traefik, worker, and userdb (so apps can reach their database). Apps cannot reach postgres, redis, minio or the API.
* `workerctl` / `traefikctl`: internal links to the socket proxies.

## Backend modules (`backend/src/modules`)
auth, users(+security), tenants, projects, storage, compute, deployments, databases, networking, monitoring, admin. Each exports an Express router built from injected dependencies (`db, storage, queues, provisioner, dns`), which is how tests swap in fakes.

Shared services: `access.js` (role resolution and `loadProject/loadResource` guards), `quota.js`, `audit.js`, `accounts.js`, `runtimes.js`, `metrics.js`, `hostMetrics.js`.

### Tenant isolation
Every resource row carries `tenant_id` and `project_id`. Routes never trust ids from the client: `loadProject`/`loadResource` fetch the row, resolve the caller's role in *its* project (tenant owner/admin, or project member) and answer **404** when there is no access (so existence is not revealed) or **403** when the role is too low. Cross-references (database→deployment, domain→deployment) are re-checked server-side, and again in the worker at deploy time.

### Roles
`super_admin` (platform operator; admin API only, no implicit access to tenant data through normal routes) · `user` · `project_admin` (create/delete resources) · `project_member` (read/use). Workspace owner is `owner` in `tenant_members`.

## Deployment pipeline (`workers/pipeline.js`)
1. API stores the zip in MinIO (`uc-system/sources/<id>/vN.zip`), creates `deployment_runs` row, enqueues a BullMQ job. Status `pending`.
2. Worker (`building`): fetch source → **safe extraction** (zip-slip, symlinks, size/file limits) or `git clone --depth 1` of a validated github.com URL → runtime validation.
3. Platform-owned Dockerfile is written (uploaded Dockerfiles are ignored): non-root user, nginx-unprivileged for static/React, `npm install --ignore-scripts`, gunicorn for Flask.
4. Image build with memory/CPU/time limits.
5. (`deploying`) Container created: memory/CPU/PID limits, all capabilities dropped, `no-new-privileges`, read-only rootfs + 64 MB tmpfs, restart policy, apps network only, Traefik labels (`Host(<slug>.apps.localhost)` + verified custom domains).
6. Health check over the apps network (HTTP < 500, 60 s). Failure → logs captured, container removed, run `failed`.
7. Success → previous container and image removed, status `running`, URL published. A failed *redeploy* keeps the previous version serving.

Status values: `pending, building, deploying, running, failed, stopped`.

## Compute abstraction
`workers/driver.js` documents the driver interface (`ensureImage, buildImage, run, start, stop, restart, remove, inspect, stats, logs, listByLabel`). `DockerDriver` implements it; a VM or remote-node driver can be added without changing the pipeline. `compute_instances.kind` is constrained to `container` today – containers are never labelled as VMs.

## Databases
`services/provisioner.js` is the only code with admin credentials for `userdb` (separate PostgreSQL server). It creates `u_<hex>` role + `db_<hex>` database, revokes `PUBLIC` access, validates identifiers. Passwords are generated server-side, shown once, stored AES-256-GCM encrypted (needed to inject into apps) with a fingerprint for display.

## Monitoring
* Worker loop (20 s): `docker inspect` + `docker stats` + HTTP health → `last_stats`/`last_health`; reconciles crashed containers into `failed`/`stopped`; 5-minute usage snapshots in `resource_usage`.
* `/metrics` (not routed through nginx/Traefik, only reachable on the platform network) exposes DB-derived gauges and container gauges for Prometheus.
* Stale (>90 s) stats are not shown; the UI shows “-” instead of made-up values.

## Database schema
`database/migrations/001_init.sql`: users, roles, tenants, tenant_members, projects, project_members, storage_buckets, stored_files, file_events, compute_instances, deployments, deployment_runs, deployment_logs, databases, database_credentials_metadata, resource_quotas, resource_usage, domains, audit_logs, refresh_tokens, password_reset_tokens. Seeds: `database/seeds/001_roles.sql`.

## Extension points
* New runtime: add to `services/runtimes.js`, `source.js` (`validateSource`, `dockerfileFor`).
* New compute driver: implement the driver interface and construct it in `workers/index.js`.
* Per-tenant networks: create a network per tenant in `pipeline.launch` and attach Traefik.
* Kubernetes: replace `DockerDriver` + Traefik labels with Deployments/Ingress objects; the API and database schema stay.
