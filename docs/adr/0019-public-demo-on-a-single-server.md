# 0019. Public demo on a single server

- Status: accepted
- Date: 2026-12-12

## Context

People who look at the project (for example interviewers) should be able to try it from a link, without
cloning the repository or running Docker. The demo has to be cheap, safe to leave open to anyone, and close
to what already runs locally. The application needs Keycloak, PostgreSQL, RabbitMQ and MinIO next to the
three services and the web app: about 4–6 GB of memory. The Kubernetes setup (ADR 0016) keeps that
infrastructure outside the cluster, so it is not a complete deployment by itself. For now there is no
server; the setup has to run locally first.

## Decision

- **One server, docker compose.** `docker-compose.demo.yml` is added on top of `docker-compose.yml` and
  runs as its own Compose project (`civicdesk-demo`), so it never touches the development containers or
  volumes. It runs the same images as CI and Kubernetes.
- **One origin behind Caddy.** Only Caddy publishes ports. It gets a Let's Encrypt certificate for the
  host name, and routes the web app, Keycloak's `/realms` and `/resources`, and the three APIs under
  `/case-api`, `/document-api` and `/notification-api` (the services share `/api/public`). One origin means
  one certificate and no cross-origin requests. Caddy does not route Keycloak's admin console, the
  `master` realm or the account console: a visitor could otherwise change the shared demo password.
- **Free host name.** Without a domain the server is `civicdesk.<ip-with-dashes>.sslip.io`, a public DNS
  name that resolves to the IP written in it. A real domain only changes `DEMO_PUBLIC_URL` and
  `DEMO_SITE_ADDRESS`.
- **Keycloak in production mode** (`start`) with `KC_HOSTNAME` set to the public URL, so tokens carry the
  public issuer however Keycloak is reached. The services read the keys over the internal network. The
  realm file lists `${DEMO_PUBLIC_URL}` among the client's redirect URIs.
- **Public demo accounts.** The web app shows a panel with one sign-in button per role. The button
  pre-fills the username (`login_hint`), and the panel shows the shared password, which nginx passes to the
  app at start-up (`DEMO_PUBLIC_PASSWORD`). A banner on every page says the data is wiped nightly and asks
  visitors not to upload real documents. `admin` gets its own password (`DEMO_ADMIN_PASSWORD`), because an
  administrator can change the public catalog.
- **Nightly reset.** A cron job (`infra/demo/reset.sh`) removes the data volumes, starts the stack again
  (the realm is imported again, which restores the passwords) and seeds demo data. The seed script runs in
  a PowerShell container on the internal network. It is now portable: it calls `curl` instead of
  `curl.exe`, and outside Windows it writes plain PNGs, because System.Drawing works only on Windows.
  Caddy's certificate volume survives the reset, because of Let's Encrypt rate limits.
- **No AI spending.** `ANTHROPIC_API_KEY` is forced empty: the local classifier answers, and the rule
  checks are unchanged.
- **Client addresses behind the proxy.** case-service trusts `X-Forwarded-For` from private addresses
  (`server.forward-headers-strategy=native`), and the .NET services enable the forwarded-headers
  middleware. Otherwise every visitor would share one rate-limit bucket: Caddy's.
- **Setup in one command.** `infra/demo/install.sh` installs Docker, writes `.env` with random secrets,
  builds the images, starts and seeds the demo, and installs the cron job.

## Alternatives considered

- **Managed Kubernetes** (AKS, GKE): the chart exists, but the cluster, a managed database, a broker
  and Keycloak cost far more than one small server, which is too much for a portfolio demo.
- **Platform services** (Render, Fly.io, Azure Container Apps): their free tiers cannot hold Keycloak and
  the data stores, and each component would need separate configuration.
- **One sub-domain per API** (as in Kubernetes): more certificates and CORS between origins. With
  sslip.io it would work too, but path prefixes keep the demo to one origin.
- **No public accounts, password on request**: safer, but the point of the demo is that anyone with the
  link can try it. Nightly reset and the banner limit the harm a visitor can do.

## Consequences

- A visitor can see and change everything the shared accounts can, until the next reset. Nothing personal
  should ever be in the demo, and the banner says so.
- Keycloak's brute-force protection can lock a shared account for a while if someone keeps typing wrong
  passwords. The next reset clears it.
- The demo runs locally with no extra settings (http://localhost:8088). Stop the development stack first
  on an 8 GB machine.
- Updating the server means `git pull`, a rebuild and a restart. There is no image registry or CI
  deployment yet.
