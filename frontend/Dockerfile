# CivicDesk frontend: static build served by unprivileged nginx (ADR 0016).
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build
# A compressed copy next to every text file, served as is by nginx (gzip_static in nginx/default.conf.template).
RUN find dist -type f \( -name '*.js' -o -name '*.css' -o -name '*.svg' -o -name '*.json' -o -name '*.webmanifest' -o -name '*.html' \) \
      -size +1k -exec gzip -9 -k {} +

FROM nginxinc/nginx-unprivileged:1.31-alpine
# Security fixes of Alpine packages published after the base image was built (the CI scan fails on them, ADR 0034).
USER root
RUN apk upgrade --no-cache
USER 101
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
