# CivicDesk notification-service (ADR 0016). Tests run in CI, not in the image build.
# Build from the repository root:  docker build -f services/notification-service/Dockerfile .
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
# Same analyzer settings as local and CI builds (warnings are errors).
COPY .editorconfig ./
WORKDIR /src/services/notification-service
COPY services/notification-service/Directory.Build.props ./
COPY services/notification-service/src/NotificationService.Api/NotificationService.Api.csproj src/NotificationService.Api/
RUN dotnet restore src/NotificationService.Api
COPY services/notification-service/src src
RUN dotnet publish src/NotificationService.Api -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=build /app ./
# Non-root user shipped with the .NET images, by number so Kubernetes can verify runAsNonRoot.
USER $APP_UID
ENV ASPNETCORE_HTTP_PORTS=8083
# 9083: Prometheus metrics (ADR 0025)
EXPOSE 8083 9083
ENTRYPOINT ["dotnet", "NotificationService.Api.dll"]
