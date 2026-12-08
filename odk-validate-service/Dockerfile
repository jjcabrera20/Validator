# Stage 1: Build runnable ODK Validate JAR from official getodk/validate source
FROM eclipse-temurin:17-jdk-jammy AS builder

RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates \
    && rm -rf /var/lib/apt/lists/*

ARG VALIDATE_REF=master
RUN git clone --depth 1 --branch "${VALIDATE_REF}" https://github.com/getodk/validate.git /validate-src

WORKDIR /validate-src
RUN ./gradlew jar --no-daemon \
    && JAR_PATH="$(find build/libs -maxdepth 1 -type f -name '*.jar' ! -name '*-sources.jar' ! -name '*-javadoc.jar' | head -n 1)" \
    && test -n "$JAR_PATH" \
    && cp "$JAR_PATH" /odk-validate.jar

# Stage 2: Minimal runtime with JRE 17 + Python standard-library HTTP server
FROM eclipse-temurin:17-jre-jammy

RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=builder /odk-validate.jar /app/odk-validate.jar
COPY server.py /app/server.py

ENV PORT=8080
ENV ALLOWED_ORIGIN=*
ENV VALIDATE_TIMEOUT_SEC=25
ENV MAX_BODY_BYTES=15728640

EXPOSE 8080

CMD ["python3", "/app/server.py"]
