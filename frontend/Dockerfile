# CivicDesk frontend: static build served by unprivileged nginx (ADR 0016).
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.31-alpine
# Defaults for a local run; Kubernetes overrides them (infra/helm/civicdesk).
ENV OIDC_AUTHORITY=http://localhost:8180/realms/civicdesk \
    OIDC_CLIENT_ID=civicdesk-frontend \
    CASE_API_URL=http://localhost:8081 \
    DOCUMENT_API_URL=http://localhost:8082 \
    NOTIFICATION_API_URL=http://localhost:8083 \
    DEMO_PUBLIC_PASSWORD=
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 8080
