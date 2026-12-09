# 0015. Distributed tracing with OpenTelemetry

- Status: accepted
- Date: 2026-12-10

## Context

One citizen action now crosses three services and a broker. Submitting a request runs in case-service,
calls document-service to lock the documents, and publishes `case.submitted`. That event starts the
pre-check in document-service and the e-mails in notification-service, which call back into
case-service. When something is slow or fails, per-service logs do not show which request caused what.
The outbox (ADR 0011) makes this harder: events are published later, by a scheduled job, not by the
request that wrote them.

## Decision

- **OpenTelemetry and W3C Trace Context everywhere.** case-service uses Spring Boot 4's
  `spring-boot-starter-opentelemetry` (Micrometer Observation bridged to the OpenTelemetry SDK). The
  .NET services use the OpenTelemetry .NET SDK with ASP.NET Core, HttpClient and Npgsql instrumentation.
  All three export over OTLP/HTTP to one endpoint (`OTEL_EXPORTER_OTLP_ENDPOINT`).
- **The trace context travels with the event.** `OutboxWriter` stores the current `traceparent` in the
  outbox row (`trace_parent`, migration V7). `OutboxPublisher` copies it into the AMQP message header.
  RabbitMQ.Client 7 reads that header and opens its "deliver" span as a child, so the consumers' work
  (database, S3, calls back to case-service) joins the trace of the original HTTP request.
- **Propagation always on, export opt-in.** Spans and propagation are always active; trace ids show up
  in logs and cross service boundaries. Spans leave the process only when `TRACING_ENABLED=true`.
  (Turning off Spring's `management.tracing.export.enabled` would also disable propagation, so only the
  OTLP exporter is switched.) Tests and laptops without a collector pay nothing.
- **Less noise.** Health probes and the polling jobs (outbox every 2 s, SLA check) are not traced.
  Sampling is 100 % (low local volume), configurable with `TRACING_SAMPLING_PROBABILITY`.
- **Jaeger v2 as the local backend.** Jaeger v2 is itself an OpenTelemetry Collector: it receives
  OTLP, keeps traces in memory and serves the UI (http://localhost:16686). It is an optional
  docker compose profile (`observability`) so the default stack stays small.

## Alternatives considered

- **OpenTelemetry Java agent** instead of the Spring starter: no code, but an extra agent jar in every
  image, and less control over what is traced. Spring Boot 4 supports OpenTelemetry natively.
- **Propagate through the event payload** (a `traceparent` field in the JSON): it mixes transport
  metadata into the business contract. Message headers are where W3C and RabbitMQ.Client expect it.
- **One span per outbox run linked to many requests**: more correct for batching, but each event has
  exactly one cause; a parent-child link is simpler to read and still accurate.
- **Grafana LGTM stack** (Tempo, Loki, Prometheus, Grafana): traces, logs and metrics together, but
  about 1 GB of memory, which the 8 GB laptop cannot spare. Because all three services export standard
  OTLP, moving to it, or to a cloud backend, changes only the endpoint.

## Consequences

- A request can be followed across services and the broker in one Jaeger view, including the time
  spent waiting in the outbox.
- Only traces are exported. Metrics and logs over OTLP are explicitly disabled until there is a backend
  for them; logs carry trace ids for correlation.
- `traceparent` in an outbox row is a 55-character string per event, which is negligible.
- In-memory Jaeger loses traces on restart: fine for development, not for production.
