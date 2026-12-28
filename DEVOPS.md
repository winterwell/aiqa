# DevOps notes

Brief notes on our production setup. No secrets in this file.
For installing from scratch, see [deploy/DEPLOYMENT.md](deploy/DEPLOYMENT.md).

Last checked against the server: 2026-12-28

## Aberdeen server

- Runs aiqa.winterwell.com, plus several non-AIQA sites (e.g. better-net, sogive, daily-deduction). A reboot affects them all.
- Hetzner, Helsinki. Hostname `ubuntu-4gb-hel1-2` (despite the name, it has 8GB RAM)
- Ubuntu 24.04, 4 CPUs, 150GB disk, no swap
- Login: `ssh aberdeen` (alias in `~/.ssh/config`, user `winterwell`)

## Sites

Nginx handles HTTPS and routes to:

- aiqa.winterwell.com - website, static files in `/opt/aiqa/website/webroot`
- app-aiqa.winterwell.com - webapp, static files in `/opt/aiqa/webapp/dist`
- server-aiqa.winterwell.com - API server, port 4318
- mcp-aiqa.winterwell.com - MCP server, port 4319

Certificates: Let's Encrypt wildcard for `*.winterwell.com`, under `/etc/letsencrypt/live/winterwell.com-0002`.

## Services

All run under systemd.

- `nginx`
- `aiqa-server` - Node API, in `/opt/aiqa/server`
- `aiqa-mcp` - MCP server, in `/opt/aiqa/mcp`
- `elasticsearch` - spans and dataset examples, port 9200. Data in `/var/lib/elasticsearch`. No password, so keep 9200 closed in the firewall.
- `redis-server` - rate limiting, port 6379

Not on this server:

- The main database is Postgres hosted by [Neon](https://console.neon.tech). The local `postgresql` service is not used by AIQA.
- The report worker (`aiqa-report-worker`) is not installed, so report embedding analysis won't work.

## Deploying

- Pushing to GitHub deploys whichever of `server`, `webapp`, `website` or `mcp` changed. See `.github/workflows`.
- For `server`, `webapp` and `website` this happens on any branch, not just main. `mcp` only deploys from main.
- The server deploy rewrites `/opt/aiqa/server/.env` from GitHub secrets and variables. Change settings there, not on the server.

## After a reboot

Check everything is up:

```bash
systemctl is-active nginx aiqa-server aiqa-mcp elasticsearch redis-server
curl localhost:9200/_cluster/health
curl localhost:4318/health
```

Check everything starts at boot (each should say `enabled`):

```bash
systemctl is-enabled nginx aiqa-server aiqa-mcp elasticsearch redis-server
```

## Troubleshooting

"Elasticsearch service unavailable" in the webapp:

- Start it, and make it start at boot: `sudo systemctl enable --now elasticsearch`
- If it won't start: `sudo journalctl -u elasticsearch -n 50`, and logs in `/var/log/elasticsearch`
- 2026-12-28: this happened after a reboot, because the service was not enabled at boot.

API logs: `journalctl -u aiqa-server -f`

## Regular jobs

- Old span deletion: `cd /opt/aiqa/server && pnpm run retention`. Scheduled by crontab. See Span Retention in [server/README.md](server/README.md).
