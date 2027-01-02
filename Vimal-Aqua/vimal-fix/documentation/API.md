# API

Base path `/api/v1`. Machine-readable description: `GET /api/v1/openapi.json`.

Responses: `{ "success": true, "data": ..., "meta"?: ... }` or `{ "success": false, "error": { "code", "message", "details"? } }`.
Error codes: `BAD_REQUEST 400`, `UNAUTHORIZED 401`, `QUOTA_EXCEEDED 402`, `FORBIDDEN 403`, `NOT_FOUND 404`, `CONFLICT 409`, `UPLOAD_REJECTED 413`, `RATE_LIMITED 429`, `PROVISIONING_FAILED 502`.

Authentication: `POST /auth/login` returns `accessToken` (15 min, send as `Authorization: Bearer`) and sets an httpOnly `uc_refresh` cookie (path `/api/v1/auth`) used by `POST /auth/refresh`, which rotates it.

| Module | Endpoints |
|---|---|
| Auth | `POST /auth/register · /auth/login · /auth/refresh · /auth/logout`, `GET /auth/me`, `GET/DELETE /auth/sessions[/:id]`, `POST /auth/password-reset/request · /confirm` |
| Users | `PATCH /users/me`, `POST /users/me/password`, `GET /security/audit-logs` |
| Tenants | `GET /tenants`, `GET /tenants/:id` (quota + usage), `GET/POST /tenants/:id/members`, `DELETE /tenants/:id/members/:userId` |
| Projects | `GET/POST /projects`, `GET/PATCH/DELETE /projects/:id`, `GET/POST /projects/:id/members`, `DELETE …/members/:userId` |
| Storage | `GET/POST /projects/:id/buckets`, `GET/PATCH/DELETE /buckets/:id`, `GET/POST /buckets/:id/files` (multipart `file`, `prefix`), `GET /buckets/:id/history`, `GET /files/:id/download`, `POST /files/:id/signed-url`, `DELETE /files/:id`, `GET /projects/:id/storage/usage`, public: `GET /public/:bucketId/*` |
| Compute | `GET /compute/images`, `GET/POST /projects/:id/compute`, `GET/DELETE /compute/:id`, `POST /compute/:id/start|stop|restart` |
| Deployments | `GET /runtimes`, `GET/POST /projects/:id/deployments` (multipart: `name, runtime, sourceType, source|repoUrl, branch, entrypoint, databaseId, env(JSON), memoryMb`), `GET/DELETE /deployments/:id`, `GET /deployments/:id/logs?after=&runId=&stream=`, `GET …/runs`, `POST …/redeploy|start|stop|restart|runtime-logs/sync`, `PUT …/env` |
| Databases | `GET/POST /projects/:id/databases`, `GET/DELETE /databases/:id`, `POST /databases/:id/rotate-credentials` |
| Networking | `GET /projects/:id/networking`, `POST /projects/:id/domains`, `POST /domains/:id/verify`, `DELETE /domains/:id` |
| Monitoring | `GET /projects/:id/monitoring`, `GET /monitoring/me`, `GET /health` |
| Admin (super admin) | `GET /admin/overview · users · tenants · projects · storage · deployments · compute · databases · deployment-failures · audit-logs · monitoring · settings`, `PATCH /admin/users/:id`, `GET/PUT /admin/quotas/:tenantId`, `POST /admin/deployments/:id/stop` |

Long-running actions (compute and deployment operations) are **asynchronous**: the call returns `queued` and the resource status changes as the worker progresses; poll the resource.
