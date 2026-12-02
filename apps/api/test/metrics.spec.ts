import type { IncomingMessage, ServerResponse } from 'node:http';
import { performance } from 'node:perf_hooks';
import { callGeneration, type GenerationRequest } from '../src/game/ai-client';
import { metricsEndpoint, observeApiRequest } from '../src/metrics';

const token = 'synthetic-metrics-credential-012345';

async function scrape(address: string, credential = token) {
  return new Promise<string | null>(resolve => {
    const request = {
      method: 'GET', url: '/internal/metrics', socket: { remoteAddress: address },
      headers: { authorization: 'Bearer ' + credential, 'x-forwarded-for': '127.0.0.1' },
    } as unknown as IncomingMessage;
    const response = {
      setHeader: jest.fn(), end: (body: string) => resolve(body),
    } as unknown as ServerResponse;
    metricsEndpoint(request, response, () => resolve(null));
  });
}

it('restricts scrapes and classifies communication and arbitrary HTTP input', async () => {
  const keys = ['VERCEL', 'AMI_METRICS_TOKEN', 'AMI_AI_INTERNAL_TOKEN', 'AI_SERVICE_URL'] as const;
  const previous = keys.map(key => process.env[key]);
  const mock = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('private-network-detail'));
  const input: GenerationRequest = {
    requestId: 'private-request-id', questionId: 'Q-DOG', category: 'CORRECT',
    locale: 'pt-BR', factIds: [], deadlineMs: 200,
  };
  try {
    delete process.env.VERCEL;
    delete process.env.AMI_METRICS_TOKEN;
    expect(await scrape('127.0.0.1')).toBeNull();
    process.env.AMI_METRICS_TOKEN = token;
    expect(await scrape('192.0.2.1')).toBeNull();
    expect(await scrape('127.0.0.1', 'wrong')).toBeNull();
    observeApiRequest('/private-path-marker?probe=private-query', 404, performance.now());
    process.env.AMI_AI_INTERNAL_TOKEN = token;
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:18000';
    expect(await callGeneration(input, 'private-text', new Date(Date.now() + 5000)))
      .toMatchObject({ generationReason: 'UNAVAILABLE' });
    const body = await scrape('127.0.0.1');
    expect(body).toContain('ami_api_ai_client_attempts_total{outcome="communication"} 1');
    expect(body).toContain('operation="other",status_class="4xx"');
    expect(body).not.toMatch(/synthetic-metrics-credential|private-/);
    process.env.VERCEL = '1';
    expect(await scrape('127.0.0.1')).toBeNull();
  } finally {
    mock.mockRestore();
    keys.forEach((key, index) => {
      const value = previous[index];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
  }
});
