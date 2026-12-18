# CivicDesk case-service (ADR 0016). Tests run in CI, not in the image build.
FROM eclipse-temurin:21-jdk-noble AS build
WORKDIR /src
COPY .mvn .mvn
COPY mvnw pom.xml ./
# Dependencies first: this layer is reused until pom.xml changes.
RUN --mount=type=cache,target=/root/.m2 sh mvnw -B -q dependency:go-offline
COPY src src
RUN --mount=type=cache,target=/root/.m2 sh mvnw -B -q package -DskipTests \
 && java -Djarmode=tools -jar target/case-service-*.jar extract --layers --launcher --destination /layers

FROM eclipse-temurin:21-jre-noble
# Security fixes of Ubuntu packages published after the base image was built (CI image scan, ADR 0034).
RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*
RUN groupadd --system --gid 10001 app && useradd --system --uid 10001 --gid app --no-create-home app
WORKDIR /app
# Spring Boot layers, least to most often changed, so a code change ships only the last one.
COPY --from=build /layers/dependencies/ ./
COPY --from=build /layers/spring-boot-loader/ ./
COPY --from=build /layers/snapshot-dependencies/ ./
COPY --from=build /layers/application/ ./
USER 10001
# 9081: health and Prometheus metrics (ADR 0025)
EXPOSE 8081 9081
# Heap follows the container memory limit; the rest is left for metaspace, threads and buffers.
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=70 -XX:+UseSerialGC -XX:+ExitOnOutOfMemoryError"
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]
