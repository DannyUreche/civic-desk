# 0016. Kubernetes deployment with Helm, Terraform and k3d

- Status: accepted
- Date: 2026-12-10

## Context

Until now every service ran with `mvnw spring-boot:run` or `dotnet run`. A real deployment needs
container images, a description of how they run (resources, probes, security, configuration), and a
repeatable way to create that environment. The project has no cloud budget, and the development laptop
has 8 GB of RAM, with Keycloak and the data stores already running in docker compose.

## Decision

- **Images.** Each service has a multi-stage Dockerfile. Images run as a non-root numeric user and
  contain no build tools. case-service uses the JRE image with Spring Boot layers (a code change ships
  only the last layer); its heap follows the memory limit (`MaxRAMPercentage`). The .NET images build
  from the repository root to use the shared `.editorconfig`, so warnings are errors as in CI.
  document-service installs Tesseract and Leptonica from Ubuntu and links them under the names the
  NuGet package expects (it ships only Windows binaries). The frontend is served by unprivileged nginx.
- **One frontend image for every environment.** nginx writes `/config.js` at start-up from environment
  variables (Keycloak and API URLs); `src/config.ts` reads it before the build-time Vite values.
- **Helm chart** `infra/helm/civicdesk` for the four application components: Deployments, Services and
  one Traefik Ingress with one host per component, because the APIs share the `/api` prefix. Probes:
  startup (Flyway and Flowable make case-service slow to start), liveness and readiness. Pods drop all
  capabilities, forbid privilege escalation, use a read-only root file system (the backends write only
  to an `emptyDir` `/tmp`) and do not mount a service-account token. The namespace enforces the
  `restricted` Pod Security Standard.
- **Credentials stay out of Helm.** The chart only references a Secret by name. **Terraform**
  (`infra/terraform`, providers `kubernetes` and `helm`) creates the namespace and the Secret and
  installs the chart. Secret values come from `TF_VAR_*` environment variables that
  `scripts/k8s-up.ps1` reads from `.env`; no secret is written to a file in the repository. A hash of
  the credentials is a pod annotation, so changing a password restarts the pods.
- **k3d locally; stateful infrastructure stays outside.** `infra/k3d/cluster.yaml` creates a one-node
  k3s cluster with the ingress on host port 8090. PostgreSQL, RabbitMQ, MinIO, Keycloak and Mailpit
  keep running in docker compose and are reached through `host.k3d.internal`, the way a cloud
  deployment would use managed databases and a managed identity provider.
- **Same issuer, different network path.** Tokens are issued for `http://localhost:8180` (what the
  browser sees). Pods cannot reach that address, so they read Keycloak's metadata and keys from
  `host.k3d.internal:8180` and still validate the issuer claim (Spring `jwk-set-uri`; .NET
  `Auth:MetadataAddress`).
- **No registry.** Images are imported straight into the cluster (`k3d image import`), tagged with the
  commit. CI builds the four images on every change but does not publish them.

## Alternatives considered

- **Everything in the cluster** (Bitnami charts for PostgreSQL, RabbitMQ and so on): closer to "one
  command", but two copies of the infrastructure do not fit in 8 GB. Managed services are also what a
  production deployment on a cloud would use.
- **Terraform creating the cluster** (a k3d provider): the k3d providers are community-maintained and
  lag behind k3d. A declarative k3d config file does the same job with the official tool, and Terraform
  stays portable to a real cluster by changing the kubeconfig context.
- **Secrets in Helm values / a values file**: they would end up in the Helm release history and could
  be committed by accident. Sealed Secrets or External Secrets would be the next step with a shared
  cluster.
- **kind or minikube**: kind has no built-in ingress or load balancer, and minikube needs its own VM.
  k3d runs k3s inside Docker with Traefik and a load balancer included.
- **Path-based ingress on one host**: the three APIs all start with `/api/...`, so routing by path would
  need a list of prefixes per service and prefix rewriting.

## Consequences

- `.\scripts\k8s-up.ps1` builds, imports and deploys everything. The web app is at
  `http://civicdesk.localhost:8090` (browsers resolve `*.localhost` to the loopback address).
- The Keycloak frontend client needs the new redirect URI. The realm file has it; a realm imported
  earlier must be updated once (admin console, or `docker compose down -v` to re-import).
- The Terraform state holds the secret values in plain text: it is git-ignored and local. A shared
  environment needs an encrypted remote backend.
- One replica per service. The .NET services apply EF Core migrations at start-up and case-service
  runs Flyway, so scaling out would move migrations to a separate job first.
