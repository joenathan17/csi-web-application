import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { recordAudit } from '../src/server/audit.ts';

test('PostgreSQL audit migration is applied and events follow business transaction boundaries', async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
  const client = await pool.connect();
  try {
    const applied = await client.query('SELECT name FROM schema_migrations WHERE name = $1', ['001_audit_events.sql']);
    assert.equal(applied.rowCount, 1);
    await client.query('BEGIN');
    await client.query('CREATE TEMPORARY TABLE audit_business_check (id uuid PRIMARY KEY) ON COMMIT DROP');
    const entityId = randomUUID();
    await client.query('INSERT INTO audit_business_check (id) VALUES ($1)', [entityId]);
    const id = await recordAudit(client, { actorKind: 'system', action: 'environment.checked', entityType: 'environment', entityId, context: { outcome: 'succeeded' } });
    const result = await client.query('SELECT actor_kind, context FROM audit_events WHERE id = $1', [id]);
    assert.equal(result.rowCount, 1);
    assert.equal(result.rows[0].context.outcome, 'succeeded');
    await client.query('ROLLBACK');
    assert.equal((await client.query('SELECT 1 FROM audit_events WHERE id = $1', [id])).rowCount, 0);
    // Verify persistence through a nested transaction boundary while leaving no test event behind.
    await client.query('BEGIN');
    await client.query('SAVEPOINT audit_write');
    const committedId = await recordAudit(client, { actorKind: 'system', action: 'environment.checked', entityType: 'environment', entityId });
    await client.query('RELEASE SAVEPOINT audit_write');
    assert.equal((await client.query('SELECT 1 FROM audit_events WHERE id = $1', [committedId])).rowCount, 1);
    await client.query('ROLLBACK');
  } finally {
    await client.query('ROLLBACK').catch(() => {});
    client.release();
    await pool.end();
  }
});
