# Security

## Implemented
* **Passwords**: bcrypt (cost 12); strength rules; identical errors/timing for unknown email vs wrong password.
* **Sessions**: short-lived JWT (HS256, algorithm pinned) + rotating opaque refresh token stored hashed (SHA-256), httpOnly + SameSite=Strict cookie, reuse detection revokes all sessions, per-session revoke, suspended users blocked on every request.
* **Authorisation**: tenant/project role checks server-side on every resource; 404 for foreign resources; super-admin API separated; tests assert no cross-tenant access for buckets, files, databases, deployments, compute, domains, monitoring.
* **Input validation**: zod on bodies, UUID checks before DB access, parameterised SQL everywhere, strict regexes for names, GitHub URLs, entrypoints, env var names; reserved env vars blocked.
* **HTTP**: helmet headers, CORS allow-list, JSON body limit, global + stricter auth rate limits, uniform error format (no stack traces).
* **Secrets**: only from environment; `.env.example` has placeholders; the backend refuses to start with missing/weak secrets; database passwords and app env vars are AES-256-GCM encrypted at rest; secret values are never returned by the API; MinIO and userdb admin credentials exist only in backend/worker environment.
* **Files**: size limits, filename/prefix sanitisation, downloads forced as attachment, public-read files served with `Content-Security-Policy: sandbox` and only safe types inline; buckets stay private in MinIO.
* **Deployments**: Docker API only via a restricted socket proxy and only from the worker; platform-owned Dockerfiles; non-root, capabilities dropped, no-new-privileges, read-only rootfs, memory/CPU/PID limits, build and pipeline timeouts, zip-slip/symlink/size protection, `--ignore-scripts` by default, isolated apps network without access to platform services, deployment quotas.
* **Audit**: auth events, resource create/delete, admin actions, credential rotation, signed-URL creation.

## Honest limitations (read before exposing this to anyone)
1. **Containers are not a hardened multi-tenant sandbox.** A kernel or Docker escape from a malicious tenant app compromises the host. Builds run package managers on untrusted input. For public registration use gVisor/Kata/Firecracker or separate build/run machines.
2. The worker's proxy can create containers (it must). A bug in the worker could therefore create privileged containers; keep worker code minimal and reviewed.
3. Tenants share one Docker network: apps can reach each other and the user-database server (which still requires valid credentials).
4. `docker-socket-proxy` and Traefik dashboard (`api.insecure`) are development conveniences; disable the dashboard on servers.
5. No MFA, e-mail verification, CAPTCHA, brute-force lockout by account (only per-IP rate limits), or IP allow-listing for admins.
6. Refresh cookies are `Secure` only when `COOKIE_SECURE=true`; run behind HTTPS in any shared environment.
7. MinIO uses its root credentials as the platform identity; create a restricted service account for production.
8. `SECRETS_KEY` loss makes stored database passwords and env vars unreadable; there is no key rotation tool yet.
9. Egress from app containers is unrestricted (apps can reach the internet).
10. Uploaded files are not virus-scanned.

## Before any public deployment
Generate fresh secrets, enable HTTPS, close published ports (5433, 9000, 9001, 8081, 9090, 3001, 3000), disable open registration or add approval, set strict quotas, back up volumes, and complete `PRODUCTION.md`.
