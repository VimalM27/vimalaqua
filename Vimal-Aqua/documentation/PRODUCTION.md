# Moving from localhost to a real server (Ubuntu Server)

This is a guide, not a hardened production recipe; read `SECURITY.md` first.

1. **Server**: Ubuntu 22.04/24.04, Docker Engine + compose plugin, 4+ GB RAM, firewall allowing only 22, 80, 443.
2. **DNS**: `A` records for `console.example.com` and a wildcard `*.apps.example.com` pointing to the server.
3. **Secrets**: `./scripts/init-env.sh`, then edit `.env`:
   ```
   CONSOLE_HOST=console.example.com
   APPS_DOMAIN=apps.example.com
   HTTP_PORT=80
   TLS_ENABLED=true
   COOKIE_SECURE=true
   ```
4. **HTTPS (Traefik)**: in `infrastructure/traefik/traefik.yml` uncomment `websecure` and `certificatesResolvers`. Wildcard certificates need the DNS challenge for your DNS provider (Let's Encrypt HTTP challenge cannot issue wildcards). In `docker-compose.yml` publish `443:443`, mount a volume at `/letsencrypt`, and set the frontend router labels to `entrypoints: websecure` with `tls.certresolver: letsencrypt`. App routers are switched to `websecure` + `certresolver` automatically when `TLS_ENABLED=true` (note: per-host certificates are requested on first use; for many apps prefer a wildcard resolver). Add an HTTP→HTTPS redirect.
5. **Remove development conveniences**: delete the `ports:` entries for postgres-adjacent services (`5433`, `9000`, `9001`, `9090`, `3001`, `3000`, `8081`) or bind them to a VPN interface; set `api.insecure: false`.
   * Signed download links need MinIO reachable by browsers: put MinIO behind Traefik at `files.example.com` and set `MINIO_PUBLIC_ENDPOINT/PORT/USE_SSL` accordingly.
6. **Custom domains**: users add a domain in Networking, create the `_unifiedcloud-verify` TXT record, press Verify; the worker re-creates the container with the new Host rule. Their DNS must point at the server.
7. **Backups**: back up volumes `pgdata`, `userdata`, `miniodata` and `.env` (losing `SECRETS_KEY` loses stored credentials). Example: `docker run --rm -v unifiedcloud_pgdata:/d -v $PWD:/b alpine tar czf /b/pgdata.tgz -C /d .`
8. **Registration policy**: disable open registration (add an approval step) until isolation is hardened.
9. **Scaling path**: external managed PostgreSQL/Redis, MinIO distributed mode or S3, a second worker host (new driver implementation), then Kubernetes (replace `DockerDriver` and label-based routing with Deployments/Ingress).
