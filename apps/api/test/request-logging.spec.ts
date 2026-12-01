import { EventEmitter } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { adoptCorrelationId, correlationHeaders, logRequest, recordRequestError } from '../src/request-logging';

it('completes the response when logging fails and ignores malformed IDs', () => {
  const logger = jest.spyOn(console, 'info').mockImplementation(() => { throw new Error('sink'); });
  const response = Object.assign(new EventEmitter(), { setHeader: jest.fn(), statusCode: 200 });
  try {
    logRequest({} as IncomingMessage, response as unknown as ServerResponse, () => {
      const initial = correlationHeaders();
      adoptCorrelationId('invalid-private-value');
      expect(correlationHeaders()).toEqual(initial);
      recordRequestError('invalid-private-code');
    });
    expect(() => response.emit('finish')).not.toThrow();
    expect(logger).toHaveBeenCalledTimes(1);
    expect(JSON.parse(logger.mock.calls[0][0])).toMatchObject({ service: 'api', statusCode: 200 });
    expect(logger.mock.calls[0][0]).not.toContain('invalid-private');
  } finally {
    logger.mockRestore();
  }
});
