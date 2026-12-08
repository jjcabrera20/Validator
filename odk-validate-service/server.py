#!/usr/bin/env python3
"""Minimal HTTP wrapper around ODKValidate.jar (getodk/validate)."""

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
import subprocess
import tempfile
import time

PORT = int(os.environ.get("PORT", "8080"))
ALLOWED_ORIGIN = os.environ.get("ALLOWED_ORIGIN", "*")
VALIDATE_JAR = os.environ.get("VALIDATE_JAR", "/app/odk-validate.jar")
TIMEOUT_SEC = int(os.environ.get("VALIDATE_TIMEOUT_SEC", "25"))
MAX_BODY_BYTES = int(os.environ.get("MAX_BODY_BYTES", str(15 * 1024 * 1024)))

_FIELD_PATTERNS = [
    re.compile(r"evaluating field\s+['\"]([^'\"]+)['\"]", re.IGNORECASE),
    re.compile(r"question\s+['\"]([^'\"]+)['\"]", re.IGNORECASE),
    re.compile(r"\$\{([A-Za-z_][A-Za-z0-9_.-]*)\}"),
    re.compile(r"/[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*/([A-Za-z_][A-Za-z0-9_.-]*)"),
]

_NOISE_PATTERNS = [
    re.compile(r"^>>\s*XForm\s+is\s+valid!?$", re.IGNORECASE),
    re.compile(r"^>>\s*XForm\s+is\s+invalid!?$", re.IGNORECASE),
    re.compile(r"^>>\s*Something\s+broke\s+the\s+parser.*$", re.IGNORECASE),
    re.compile(r"^Result:\s*(Valid|Invalid)$", re.IGNORECASE),
]


def _extract_field(text: str):
    for pat in _FIELD_PATTERNS:
        m = pat.search(text)
        if m:
            return m.group(1)
    return None


def _clean_line(line: str) -> str:
    cleaned = re.sub(r"^>>\s*", "", line.strip())
    # Avoid leaking internal XForm wording when surfaced in an XLSForm-only UI
    cleaned = re.sub(r"\bXForms?\b", "form", cleaned)
    return cleaned


def _parse_validate_output(returncode: int, stdout: str, stderr: str):
    errors = []
    warnings = []
    seen_errors = set()
    seen_warnings = set()

    def push_item(target, seen, msg):
        cleaned = _clean_line(msg)
        if not cleaned or cleaned in seen:
            return
        seen.add(cleaned)
        item = {"message": cleaned}
        field = _extract_field(msg)
        if field:
            item["field"] = field
        target.append(item)

    raw_lines = []
    for src_text in (stderr, stdout):
        if src_text:
            raw_lines.extend(src_text.splitlines())

    current_block = []
    current_kind = None  # "error" | "warning" | "info"

    def flush_block():
        nonlocal current_block, current_kind
        if not current_block:
            return
        text = "\n".join(current_block).strip()
        current_block = []
        if not text:
            return
        if any(p.match(text) for p in _NOISE_PATTERNS):
            return
        if current_kind == "warning":
            push_item(warnings, seen_warnings, text)
        elif current_kind == "error" or returncode != 0:
            push_item(errors, seen_errors, text)

    for raw in raw_lines:
        stripped = raw.strip()
        if not stripped:
            flush_block()
            current_kind = None
            continue

        if any(p.match(stripped) for p in _NOISE_PATTERNS):
            flush_block()
            current_kind = None
            continue

        is_warning_start = stripped.lower().startswith(("warning:", ">> warning"))
        is_explicit_block_start = stripped.startswith(">>")

        if is_warning_start:
            flush_block()
            current_kind = "warning"
            current_block.append(stripped)
        elif is_explicit_block_start:
            flush_block()
            current_kind = "error"
            current_block.append(stripped)
        elif current_block:
            # Skip verbose Java stack frames from repeating inside concise diagnostic message
            if stripped.startswith("at ") and ("(" in stripped and ")" in stripped):
                continue
            current_block.append(stripped)
        else:
            current_kind = "error" if returncode != 0 else "info"
            if current_kind == "error":
                current_block.append(stripped)

    flush_block()

    if returncode != 0 and not errors:
        fallback = (stderr or stdout or "ODK Validate reported an invalid form.").strip()
        push_item(errors, seen_errors, fallback)

    return {
        "valid": returncode == 0 and len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
    }


class ValidateHandler(BaseHTTPRequestHandler):
    def _send_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", ALLOWED_ORIGIN)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _send_json(self, status: int, payload: dict):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self._send_cors_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors_headers()
        self.end_headers()

    def do_GET(self):
        if self.path in ("/health", "/"):
            self._send_json(200, {"ok": True, "service": "odk-validate"})
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self):
        if self.path != "/validate":
            self._send_json(404, {"error": "Not found"})
            return

        try:
            content_length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self._send_json(400, {"error": "Invalid Content-Length"})
            return

        if content_length <= 0 or content_length > MAX_BODY_BYTES:
            self._send_json(400, {"error": "Request body is empty or exceeds size limit."})
            return

        raw_body = self.rfile.read(content_length)
        content_type = (self.headers.get("Content-Type") or "").lower()

        if "application/json" in content_type:
            try:
                parsed_body = json.loads(raw_body.decode("utf-8"))
                xml_str = parsed_body.get("xml", "")
            except Exception:
                self._send_json(400, {"error": "Invalid JSON payload."})
                return
        else:
            xml_str = raw_body.decode("utf-8", errors="replace")

        if not isinstance(xml_str, str) or not xml_str.strip():
            self._send_json(400, {"error": "Missing form payload."})
            return

        start_ms = time.monotonic()
        tmp_path = None
        try:
            with tempfile.NamedTemporaryFile(
                mode="w", suffix=".xml", encoding="utf-8", delete=False
            ) as tmp:
                tmp.write(xml_str)
                tmp_path = tmp.name

            proc = subprocess.run(
                ["java", "-Xmx512m", "-jar", VALIDATE_JAR, tmp_path],
                capture_output=True,
                text=True,
                timeout=TIMEOUT_SEC,
            )
            result = _parse_validate_output(proc.returncode, proc.stdout, proc.stderr)
            result["durationMs"] = int((time.monotonic() - start_ms) * 1000)
            self._send_json(200, result)
        except subprocess.TimeoutExpired:
            self._send_json(
                504,
                {
                    "valid": False,
                    "errors": [{"message": f"ODK Validate timed out after {TIMEOUT_SEC}s."}],
                    "warnings": [],
                },
            )
        except Exception as exc:
            self._send_json(500, {"error": f"Validation runner failed: {exc}"})
        finally:
            if tmp_path and os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass

    def log_message(self, format, *args):
        # Suppress noisy per-request stderr logging
        return


if __name__ == "__main__":
    server = ThreadingHTTPServer(("0.0.0.0", PORT), ValidateHandler)
    print(f"ODK Validate HTTP server listening on :{PORT}", flush=True)
    server.serve_forever()
