import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { recordAudit } from '../src/server/audit.ts';

test('audit events use the supplied transaction client and parameterized values', async () => {
  const calls = [];
  const client = { query: async (...args) => calls.push(args) };
  const actorId = randomUUID();
  const entityId = randomUUID();
  const id = await recordAudit(client, { actorKind: 'staff', actorId, action: 'distributor.activated', entityType: 'distributor', entityId, context: { previousStatus: 'inactive', newStatus: 'active' } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0].includes(entityId), false);
  assert.deepEqual(calls[0][1].slice(0, 6), [id, 'staff', actorId, 'distributor.activated', 'distributor', entityId]);
});

test('audit validation rejects arbitrary secret fields and staff events without an actor before SQL', async () => {
  let calls = 0;
  const client = { query: async () => calls++ };
  const base = { actorKind: 'system', action: 'pdf.failed', entityType: 'submission', entityId: randomUUID() };
  await assert.rejects(recordAudit(client, { ...base, context: { token: 'PRIVATE_TOKEN' } }));
  await assert.rejects(recordAudit(client, { ...base, actorKind: 'staff' }));
  await assert.rejects(recordAudit(client, { ...base, context: { failureCode: 'full provider error with a secret' } }));
  assert.equal(calls, 0);
});
