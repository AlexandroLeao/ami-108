import { HttpException, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { gameMode } from './game-access';
import { adoptCorrelationId, recordRequestError } from '../request-logging';

@Injectable()
export class GameInternalGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const mode = gameMode();
    if (mode === 'disabled') return this.reject();
    const http = context.switchToHttp();
    const { headers } = http.getRequest<{ headers: Record<string, string | string[] | undefined> }>();
    const authenticated = this.matchesToken(process.env.AMI_API_INTERNAL_TOKEN, headers['x-ami-internal-token']);
    if (mode === 'public' && !authenticated) return this.reject();
    if (authenticated) adoptCorrelationId(headers['x-correlation-id']);
    return true;
  }

  private matchesToken(secret: string | undefined, supplied: unknown): boolean {
    if (!secret || typeof supplied !== 'string') return false;
    const expected = Buffer.from(secret, 'utf8');
    const actual = Buffer.from(supplied, 'utf8');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  private reject(): never {
    recordRequestError('NOT_AVAILABLE');
    throw new HttpException(
      { code: 'NOT_AVAILABLE', message: 'NOT_AVAILABLE', requestId: randomUUID() }, 404,
    );
  }
}
