# Public demo

The whole application on one server, behind Caddy with HTTPS, with demo accounts anyone can use and data
that is wiped every night. Why it is built this way: [ADR 0019](../../docs/adr/0019-public-demo-on-a-single-server.md).

## Try it locally

Stop the development stack first (`docker compose --profile app stop`) on a machine with 8 GB of RAM.

```powershell
docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile app up -d --build --wait
docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile app --profile seed run --rm demo-seed
```

Open http://localhost:8088. The demo uses its own containers and volumes (Compose project
`civicdesk-demo`), so your development data is untouched. Remove it with
`docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile app down -v`.

## Put it on a server

1. Create an Ubuntu 24.04 server with 4 vCPUs and 8 GB of RAM (for example Hetzner Cloud CX32, about €7 a
   month, billed by the hour). Add your SSH key, and allow inbound ports 22, 80 and 443.
2. Connect and install:

   ```bash
   ssh root@<server-ip>
   git clone https://github.com/DannyUreche/civic-desk.git && cd civic-desk
   infra/demo/install.sh            # or: infra/demo/install.sh demo.example.com
   ```

   The first run takes about 15 minutes (building the images). At the end it prints the URL, for example
   `https://civicdesk.203-0-113-7.sslip.io`.
3. Open the URL. The home page shows the demo accounts and their shared password.

`install.sh` writes `.env` with random secrets (mode 600). The `admin` password is `DEMO_ADMIN_PASSWORD`
in that file and is not shown on the site.

## Running it

| Task | Command (in the repository folder on the server) |
|---|---|
| Reset the data now | `infra/demo/reset.sh` |
| Reset log | `tail /var/log/civicdesk-demo-reset.log` (nightly at 03:00 server time) |
| Deploy a new version | `git pull && docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile app up -d --build --wait` |
| Logs of one service | `docker compose -f docker-compose.yml -f docker-compose.demo.yml logs -f case-service` |
| Stop the demo | `docker compose -f docker-compose.yml -f docker-compose.demo.yml --profile app down` and delete `/etc/cron.d/civicdesk-demo` |

Only Caddy is reachable from outside. Keycloak's admin console, RabbitMQ, MinIO and Mailpit are not
published. To reach one, use an SSH tunnel to the container's address on the server.
