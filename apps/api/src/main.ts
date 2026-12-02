import 'reflect-metadata';
import type { LoggerService } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { metricsEndpoint } from './metrics';
import { startTelemetry, stopTelemetry } from './telemetry';
import { logOperational, logRequest } from './request-logging';

// Framework messages may embed exception text, URLs or private configuration.
const logger: LoggerService = {
  log() { /* Bootstrap emits its own ready event. */ },
  error() { logOperational('framework.error', 'error'); },
  warn() { logOperational('framework.warning', 'warn'); },
  fatal() { logOperational('framework.error', 'error'); },
};

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { logger, abortOnError: false });
  startTelemetry();
  app.use(metricsEndpoint);
  app.use(logRequest);
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? '3001'), '0.0.0.0');
  logOperational('startup.ready', 'info');
}

process.once('beforeExit', () => { void stopTelemetry(); });

void bootstrap().catch(() => {
  logOperational('startup.failed', 'error');
  process.exitCode = 1;
});
