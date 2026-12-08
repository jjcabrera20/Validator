# ODK Validate Service

Lightweight containerized HTTP wrapper around [`getodk/validate`](https://github.com/getodk/validate) (JavaRosa) for deep XLSForm validation.

## Endpoints

- `GET /health` — Health check (`{"ok": true, "service": "odk-validate"}`)
- `POST /validate` — Accepts `{"xml": "..."}` JSON, executes `java -jar /app/odk-validate.jar`, and returns:
  ```json
  {
    "valid": true,
    "errors": [],
    "warnings": [],
    "durationMs": 412
  }
  ```

## Run Locally with Docker

```bash
docker build -t odk-validate-service ./odk-validate-service
docker run --rm -p 8080:8080 -e ALLOWED_ORIGIN="*" odk-validate-service
```

## Deploy to Google Cloud Run

```bash
gcloud run deploy odk-validate-service \
  --source ./odk-validate-service \
  --region us-central1 \
  --allow-unauthenticated \
  --memory 1Gi \
  --set-env-vars ALLOWED_ORIGIN=https://<your-org>.github.io
```

Then configure the repository variable `VITE_ODK_VALIDATE_URL` in GitHub (`Settings -> Secrets and variables -> Actions -> Variables`) with the deployed Cloud Run URL (for example `https://odk-validate-service-xxxx.run.app`).
