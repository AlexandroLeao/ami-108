import 'reflect-metadata';
import type { LoggerService } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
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
  app.use(logRequest);
  app.enableShutdownHooks();
  await app.listen(Number(process.env.PORT ?? '3001'), '0.0.0.0');
  logOperational('startup.ready', 'info');
}

void bootstrap().catch(() => {
  logOperational('startup.failed', 'error');
  process.exitCode = 1;
});
