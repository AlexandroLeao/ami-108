import logging
import os
from functools import lru_cache

import requests
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http import Compression
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor
from opentelemetry.trace.propagation.tracecontext import TraceContextTextMapPropagator


@lru_cache(maxsize=1)
def _tracer() -> trace.Tracer:
    raw = os.getenv("AMI_OTLP_PORT", "")
    if os.getenv("VERCEL") == "1" or not raw.isascii() or not raw.isdecimal() or len(raw) > 5:
        return trace.NoOpTracer()
    port = int(raw)
    if not 1 <= port <= 65535:
        return trace.NoOpTracer()
    if os.getenv("OTEL_EXPORTER_OTLP_HEADERS") or os.getenv("OTEL_EXPORTER_OTLP_TRACES_HEADERS"):
        return trace.NoOpTracer()
    try:
        # The collector's failed HTTP response body is outside the game's log contract.
        logging.getLogger(OTLPSpanExporter.__module__).disabled = True
        session = requests.Session()
        session.trust_env = False
        session.max_redirects = 0
        exporter = OTLPSpanExporter(
            endpoint=f"http://127.0.0.1:{port}/v1/traces",
            headers={"content-type": "application/x-protobuf"},
            timeout=0.5,
            compression=Compression.NoCompression,
            session=session,
        )
        provider = TracerProvider(resource=Resource(attributes={"service.name": "ami-ai"}))
        provider.add_span_processor(BatchSpanProcessor(
            exporter, max_queue_size=128, max_export_batch_size=32, schedule_delay_millis=200,
            export_timeout_millis=600,
        ))
        return provider.get_tracer("ami-game")
    except Exception:  # noqa: BLE001 - telemetry setup is optional
        logging.getLogger(__name__).warning("OpenTelemetry setup failed for ami-ai")
        return trace.NoOpTracer()


def generation_span(traceparents: list[str], correlation_id: str) -> trace.Span:
    # The caller authenticates first. Allow only the traceparent carrier.
    carrier = {"traceparent": traceparents[0]} if len(traceparents) == 1 else {}
    if len(carrier.get("traceparent", "")) != 55:
        carrier = {}
    parent = TraceContextTextMapPropagator().extract(carrier)
    return _tracer().start_span(
        "ai.generate", context=parent, kind=trace.SpanKind.SERVER,
        attributes={"ami.correlation_id": correlation_id},
    )
