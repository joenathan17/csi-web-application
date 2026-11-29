import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { createApplicationLogger } from '../src/server/logging.ts';

test('HTTP logs retain support correlation without logging invitation credentials or bodies', async () => {
  const lines = [];
  const logger = createApplicationLogger({ write: line => lines.push(line) });
  const app = Fastify({ loggerInstance: logger });
  app.post('/invite/:token', async () => ({ received: true }));
  try {
    const response = await app.inject({
      method: 'POST', url: '/invite/PRIVATE_TOKEN?otp=PRIVATE_CODE',
      headers: { authorization: 'Bearer PRIVATE_API_KEY', cookie: 'session=PRIVATE_COOKIE' },
      payload: { password: 'PRIVATE_PASSWORD', answers: { address: 'PRIVATE_ADDRESS' } },
    });
    assert.equal(response.statusCode, 200);
    const output = lines.join('');
    for (const value of ['PRIVATE_TOKEN', 'PRIVATE_CODE', 'PRIVATE_API_KEY', 'PRIVATE_COOKIE', 'PRIVATE_PASSWORD', 'PRIVATE_ADDRESS']) {
      assert.equal(output.includes(value), false, 'Sensitive request data must be absent');
    }
    const records = lines.map(line => JSON.parse(line));
    assert.ok(records.some(record => record.reqId));
    assert.ok(records.every(record => record.version && record.time.endsWith('Z')));
    assert.ok(records.some(record => record.res?.statusCode === 200));
  } finally { await app.close(); }
});

test('error messages, nested credentials, and CSI answers are excluded from structured output', () => {
  const lines = [];
  const logger = createApplicationLogger({ write: line => lines.push(line) });
  const err = Object.assign(new Error('PRIVATE_ERROR_SQL_AND_PASSWORD'), { code: 'ETIMEDOUT' });
  logger.error({ err, password: 'PRIVATE_PASSWORD', credentials: { secret: 'PRIVATE_API_SECRET' }, answers: { name: 'PRIVATE_PIC' } }, 'Background processing failed');
  const output = lines.join('');
  assert.equal(output.includes('PRIVATE_'), false);
  assert.equal(JSON.parse(lines[0]).err.code, 'ETIMEDOUT');
});
