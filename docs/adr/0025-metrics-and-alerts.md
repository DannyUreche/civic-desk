# 0025. Metrics and alerts with Prometheus

- Status: accepted
- Date: 2026-12-17

## Context

Traces (ADR 0015) explain one slow or failed request, and the load-test dashboard (ADR 0021) only lives during a
k6 run. Nothing told an operator that a service was down, that a consumer had dead-lettered events (a citizen
missed a notification), or that the outbox had stopped publishing (no pre-check, certificate or e-mail until it
resumes). Prometheus and Grafana were already in the repository for k6.

## Decision

- **Every service exposes Prometheus metrics on its own port**, never on the application port: case-service
  9081 (Spring Boot actuator: `/metrics` and, moved there too, `/health`), document-service 9082 and
  notification-service 9083 (`prometheus-net` `KestrelMetricServer`, `METRICS_PORT`, 0 turns it off). Caddy and the
  ingress only forward the application ports, so metrics are never public and need no token. Health of the .NET
  services stays on the application port; case-service health moves with the actuator (compose healthcheck and
  Helm probes updated), because Spring Boot puts all actuator endpoints on the management port.
- **Standard metrics**: HTTP requests by status and route with latency histograms (Micrometer
  `http_server_requests_seconds`; ASP.NET Core's meter, which prometheus-net names
  `microsoft_aspnetcore_hosting_http_server_request_duration`), JVM and .NET runtime,
  and RabbitMQ's per-queue depth from its built-in `rabbitmq_prometheus` plugin.
- **Business metrics**: case-service gauges read from the database at scrape time, at most every 10 s
  (`civicdesk_cases{status}`, `civicdesk_cases_overdue`, `civicdesk_outbox_pending`,
  `civicdesk_outbox_oldest_age_seconds`), so every replica reports the same numbers; prometheus-net counters with explicit names in the .NET
  services for e-mail outcomes (`civicdesk_emails_total{outcome}`) and pre-checked documents
  (`civicdesk_precheck_documents_total{classifier,status}`). No label carries personal data or a case id.
- **Alerts** in `infra/docker/monitoring/alerts.yml`, each named after what a citizen or clerk would notice:
  service down, more than 1% server errors for 5 minutes, dead-lettered events, outbox stuck for 5 minutes,
  e-mails given up, cases newly overdue. Alertmanager e-mails them through Mailpit locally; a real deployment
  points it at its mail relay or a chat receiver.
- **Compose profile `monitoring`** starts Prometheus, Alertmanager and Grafana with the provisioned
  "CivicDesk services" dashboard; the files moved from `infra/docker/loadtest` to `infra/docker/monitoring`, and
  k6 still pushes into the same Prometheus. The Helm chart adds the `prometheus.io/*` pod annotations, so a cluster
  Prometheus finds the pods without extra configuration.

## Consequences

- An operator sees at a glance whether citizens are being served, and gets an e-mail when they are not.
- One more port per service to know about; the k3d and demo setups do not run Prometheus by default (memory).
- Two naming schemes for HTTP metrics (Micrometer, and prometheus-net's meter-prefixed names): the dashboard and
  the error-rate alert query both with `or`. The OpenTelemetry Prometheus exporter would give standard names but is
  still a beta; switching later changes only those queries. EventCounters are suppressed (the meters say the same).
- Business gauges cost three small queries per scrape; the 10-second cache keeps that flat however many
  Prometheus servers scrape.
