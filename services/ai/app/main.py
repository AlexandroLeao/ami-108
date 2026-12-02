import os
import secrets
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from time import perf_counter
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse, PlainTextResponse, Response
from opentelemetry.trace import StatusCode, use_span
from pydantic import BaseModel, ValidationError

from app.cloudflare_provider import cloudflare_provider
from app.generation import GenerationRequest, GenerationResult, Provider, generate
from app.groq_provider import groq_provider
from app.metrics import observe_http, observe_result, scrape
from app.ollama_provider import local_provider
from app.request_logging import trusted_id, write_log
from app.telemetry import generation_span


class HealthResponse(BaseModel):
    status: str
    service: str


def create_app(
    provider: Provider | None = None, internal_token: str | None = None
) -> FastAPI:
    app = FastAPI(title="AMI-108 AI service", version="0.0.0")

    @app.middleware("http")
    async def log_generation(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        if request.url.path != "/internal/generate":
            return await call_next(request)
        request.state.correlation_id = str(uuid4())
        request.state.error_code = None
        started = perf_counter()
        try:
            response = await call_next(request)
        except Exception:  # noqa: BLE001 - preserve a generic error at the HTTP boundary
            request.state.error_code = "INTERNAL_ERROR"
            response = PlainTextResponse("Internal Server Error", status_code=500)
        response.headers["X-Correlation-ID"] = request.state.correlation_id
        try:
            write_log(
                datetime.now(UTC).isoformat(), request.state.correlation_id,
                response.status_code, round((perf_counter() - started) * 1000),
                request.state.error_code,
            )
        except Exception:  # noqa: BLE001, S110 - a failed sink must not change the response
            pass
        return response

    @app.middleware("http")
    async def record_http(
        request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        path = request.url.path
        if path == "/internal/metrics":
            return await call_next(request)
        started = perf_counter()
        status = 500
        try:
            response = await call_next(request)
            status = response.status_code
            return response
        finally:
            observe_http(path, status, started)

    @app.get("/internal/metrics", include_in_schema=False)
    def metrics(request: Request) -> Response:
        return scrape(request)

    @app.get("/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        return HealthResponse(status="ok", service="ai")

    def error(request: Request, status: int, code: str) -> JSONResponse:
        request.state.error_code = code
        return JSONResponse(
            status_code=status,
            content={"code": code, "message": code, "requestId": str(uuid4())},
        )

    @app.post("/internal/generate", response_model=GenerationResult)
    async def generate_utterance(request: Request) -> GenerationResult | JSONResponse:
        # Disabled by default. No authentication secret is committed or passed to
        # the provider. The browser facade cannot access this internal route.
        configured = internal_token
        supplied = request.headers.get("authorization", "")
        if not configured or not secrets.compare_digest(
            supplied.encode("utf-8"), ("Bearer " + configured).encode("utf-8")
        ):
            return error(request, 403, "NOT_AUTHORIZED")
        accepted_id = trusted_id(request.headers.getlist("x-correlation-id"))
        if accepted_id is not None:
            request.state.correlation_id = accepted_id
        span = generation_span(
            request.headers.getlist("traceparent"), request.state.correlation_id
        )
        with use_span(span, end_on_exit=True, record_exception=False, set_status_on_exception=False):
            result = await process_generation(request)
            if isinstance(result, JSONResponse):
                span.set_attribute("http.response.status_code", result.status_code)
            else:
                span.set_attribute("http.response.status_code", 200)
                if result.status == "FALLBACK_REQUIRED":
                    span.set_status(StatusCode.ERROR)
                    span.set_attribute("ami.generation.outcome", "fallback")
                else:
                    span.set_attribute("ami.generation.outcome", "validated")
            return result

    async def process_generation(request: Request) -> GenerationResult | JSONResponse:
        if request.headers.get("content-type", "").split(";")[0].strip() != "application/json":
            return error(request, 400, "INVALID_INPUT")
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > 8192:
                return error(request, 400, "INVALID_INPUT")
            body.extend(chunk)
        try:
            parsed = GenerationRequest.model_validate_json(body)
        except ValidationError:
            return error(request, 400, "INVALID_INPUT")
        result = await generate(parsed, provider)
        observe_result(result.reason if result.status == "FALLBACK_REQUIRED" else None)
        if result.status == "FALLBACK_REQUIRED":
            request.state.error_code = result.reason
        return result

    return app


# Provider mode must be explicitly configured; no network access when disabled.
# Authored fallback and health remain unchanged with default environment.
app = create_app(
    provider=local_provider() or cloudflare_provider() or groq_provider(),
    internal_token=os.getenv("AMI_AI_INTERNAL_TOKEN"),
)
