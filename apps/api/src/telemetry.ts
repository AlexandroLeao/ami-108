import { ROOT_CONTEXT, SpanKind, SpanStatusCode, defaultTextMapSetter, trace, type Span } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import { resourceFromAttributes } from '@opentelemetry/resources';
import { BatchSpanProcessor, TracerProvider } from '@opentelemetry/sdk-trace';

const context = new AsyncLocalStorageContextManager();
const propagator = new W3CTraceContextPropagator();
let provider: TracerProvider | undefined;

export function startTelemetry() {
  const port = Number(process.env.AMI_OTLP_PORT);
  if (process.env.VERCEL === '1' || !Number.isInteger(port) || port < 1 || port > 65535) return;
  // The upstream exporter merges ambient headers with explicitly supplied headers.
  if (process.env.OTEL_EXPORTER_OTLP_HEADERS || process.env.OTEL_EXPORTER_OTLP_TRACES_HEADERS ||
      process.env.OTEL_EXPORTER_OTLP_COMPRESSION || process.env.OTEL_EXPORTER_OTLP_TRACES_COMPRESSION) return;
  try {
    const exporter = new OTLPTraceExporter({
      url: 'http://127.0.0.1:' + port + '/v1/traces',
      headers: { 'content-type': 'application/x-protobuf' },
      timeoutMillis: 500,
      concurrencyLimit: 1,
    });
    provider = new TracerProvider({
      resource: resourceFromAttributes({ 'service.name': 'ami-api' }),
      spanProcessors: [new BatchSpanProcessor({
        exporter,
        maxQueueSize: 128, maxExportBatchSize: 32, scheduledDelayMillis: 200, exportTimeoutMillis: 600,
      })],
    });
  } catch {
    console.warn('OpenTelemetry setup failed for ami-api');
  }
}

export async function stopTelemetry() {
  try { await provider?.shutdown(); } catch { /* Export is best-effort. */ }
}

export function withGameSpan(correlationId: string, gameRoute: boolean, run: (span?: Span) => void) {
  if (!provider || !gameRoute) return run();
  const span = provider.getTracer('ami-game').startSpan('game.request', {
    kind: SpanKind.SERVER, attributes: { 'ami.correlation_id': correlationId },
  }, ROOT_CONTEXT);
  context.with(trace.setSpan(ROOT_CONTEXT, span), run, undefined, span);
}

export function updateSpanCorrelation(id: string) {
  trace.getSpan(context.active())?.setAttribute('ami.correlation_id', id);
}

export function finishGameSpan(span: Span | undefined, status?: number) {
  if (status !== undefined) span?.setAttribute('http.response.status_code', status);
  if (status === undefined || status >= 500) span?.setStatus({ code: SpanStatusCode.ERROR });
  span?.end();
}

export async function withGenerationSpan<T extends { generationStatus: string }>(run: () => Promise<T>) {
  const parent = context.active();
  if (!provider || !trace.getSpan(parent)) return run();
  const span = provider.getTracer('ami-game').startSpan('ai.generate', { kind: SpanKind.CLIENT }, parent);
  try {
    const result = await context.with(trace.setSpan(parent, span), run);
    const outcome = result.generationStatus === 'VALIDATED' ? 'validated' : 'fallback';
    span.setAttribute('ami.generation.outcome', outcome);
    if (outcome === 'fallback') span.setStatus({ code: SpanStatusCode.ERROR });
    return result;
  } finally {
    span.end();
  }
}

export function traceHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (provider) propagator.inject(context.active(), headers, defaultTextMapSetter);
  return headers.traceparent ? { traceparent: headers.traceparent } : {};
}
