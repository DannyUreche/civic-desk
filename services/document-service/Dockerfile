# CivicDesk document-service (ADR 0016). Tests run in CI, not in the image build.
# Build from the repository root:  docker build -f services/document-service/Dockerfile .
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src
# Same analyzer settings as local and CI builds (warnings are errors).
COPY .editorconfig ./
WORKDIR /src/services/document-service
COPY services/document-service/Directory.Build.props ./
COPY services/document-service/src/DocumentService.Api/DocumentService.Api.csproj src/DocumentService.Api/
RUN dotnet restore src/DocumentService.Api
# Sources, plus the OCR language data when it was already downloaded locally (otherwise the build fetches it).
COPY services/document-service/ ./
RUN dotnet publish src/DocumentService.Api -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0
# OCR (ADR 0013): the Tesseract NuGet package ships Windows binaries only; on Linux it loads the
# distribution's libraries under the names it expects.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libtesseract5 liblept5 \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /app/x64 \
 && ln -s /usr/lib/x86_64-linux-gnu/liblept.so.5 /app/x64/libleptonica-1.82.0.so \
 && ln -s /usr/lib/x86_64-linux-gnu/libtesseract.so.5 /app/x64/libtesseract50.so \
 && ln -s /usr/lib/x86_64-linux-gnu/libdl.so.2 /usr/lib/x86_64-linux-gnu/libdl.so
WORKDIR /app
COPY --from=build /app ./
# Non-root user shipped with the .NET images, by number so Kubernetes can verify runAsNonRoot.
USER $APP_UID
ENV ASPNETCORE_HTTP_PORTS=8082
# 9082: Prometheus metrics (ADR 0025)
EXPOSE 8082 9082
ENTRYPOINT ["dotnet", "DocumentService.Api.dll"]
