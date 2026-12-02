import os
import re
import secrets
from time import perf_counter

from prometheus_client import (
    CONTENT_TYPE_LATEST,
    CollectorRegistry,
    Counter,
    Histogram,
    generate_latest,
)
from starlette.requests import Request
from starlette.responses import Response

_REGISTRY = CollectorRegistry()
_BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10)
_OPERATIONS = {"/health": "health", "/internal/generate": "generate"}
_OUTCOMES = frozenset({
    "validated", "unavailable", "timeout", "invalid_output", "budget_exceeded",
    "unauthorized_context",
})
_HTTP_DURATION = Histogram(
    "ami_ai_http_request_duration_seconds", "Completed AI HTTP requests.",
    ("operation", "status_class"), buckets=_BUCKETS, registry=_REGISTRY,
)
_RESULTS = Counter(
    "ami_ai_generation_results_total", "AI service generation results, including local fallbacks.",
    ("outcome",), registry=_REGISTRY,
)
_ATTEMPTS = Counter(
    "ami_ai_provider_attempts_total", "Actual provider attempts by outcome.",
    ("outcome",), registry=_REGISTRY,
)
_DURATION = Histogram(
    "ami_ai_provider_duration_seconds", "Provider attempt and output validation duration.",
    ("outcome",), buckets=_BUCKETS, registry=_REGISTRY,
)


def metrics_token() -> str | None:
    token = os.getenv("AMI_METRICS_TOKEN", "")
    if os.getenv("VERCEL") == "1" or re.fullmatch(r"[A-Za-z0-9_-]{32,128}", token) is None:
        return None
    return token


def _outcome(reason: str | None) -> str:
    return "validated" if reason is None else reason.lower() if reason.lower() in _OUTCOMES else "other"


def observe_http(path: str, status: int, started: float) -> None:
    if metrics_token() is None:
        return
    operation = _OPERATIONS.get(path.rstrip("/"), "other")
    status_class = f"{status // 100}xx" if 100 <= status < 600 else "other"
    try:
        _HTTP_DURATION.labels(operation, status_class).observe(perf_counter() - started)
    except Exception:  # noqa: BLE001, S110 - best-effort metrics
        pass


def observe_result(reason: str | None) -> None:
    if metrics_token() is None:
        return
    try:
        _RESULTS.labels(_outcome(reason)).inc()
    except Exception:  # noqa: BLE001, S110 - best-effort metrics
        pass


def observe_provider(reason: str | None, started: float) -> None:
    if metrics_token() is None:
        return
    try:
        outcome = _outcome(reason)
        _ATTEMPTS.labels(outcome).inc()
        _DURATION.labels(outcome).observe(perf_counter() - started)
    except Exception:  # noqa: BLE001, S110 - best-effort metrics
        pass


def scrape(request: Request) -> Response:
    token = metrics_token()
    if (not token or not request.client
        or request.client.host not in {"127.0.0.1", "::1", "::ffff:127.0.0.1"}
        or not secrets.compare_digest(
            request.headers.get("authorization", "").encode(), ("Bearer " + token).encode()
        )):
        return Response(status_code=404)
    return Response(
        generate_latest(_REGISTRY), media_type=CONTENT_TYPE_LATEST,
        headers={"Cache-Control": "private, no-store"},
    )
