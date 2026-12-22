import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';

const machineCode = z.string().regex(/^[A-Z0-9_]{1,64}$/);
const status = z.enum(['active', 'inactive', 'deleted', 'pending', 'approved', 'rejected', 'used', 'revoked', 'expired', 'queued', 'uploading', 'stored', 'failed', 'sync_pending']);
const auditEventSchema = z.object({
  actorKind: z.enum(['staff', 'public', 'system']),
  actorId: z.string().uuid().optional(),
  action: z.string().regex(/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9_]*)+$/).max(100),
  entityType: z.string().regex(/^[a-z][a-z0-9_]*$/).max(50),
  entityId: z.string().uuid(),
  requestId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/).optional(),
  context: z.object({
    previousStatus: status.optional(),
    newStatus: status.optional(),
    previousLastNumber: z.number().int().nonnegative().optional(),
    newLastNumber: z.number().int().nonnegative().optional(),
    submissionVersion: z.number().int().positive().optional(),
    deliveryMethod: z.enum(['email', 'manual']).optional(),
    outcome: z.enum(['succeeded', 'rejected', 'failed']).optional(),
    failureCode: machineCode.optional(),
    reasonCode: machineCode.optional(),
  }).strict().default({}),
}).strict().superRefine((event, ctx) => {
  if (event.actorKind === 'staff' && !event.actorId) {
    ctx.addIssue({ code: 'custom', message: 'Staff audit events require an actor ID', path: ['actorId'] });
  }
});

export type AuditEvent = z.input<typeof auditEventSchema>;

/** Pass the same checked-out transaction client used for the business mutation. */
export async function recordAudit(client: Pick<PoolClient, 'query'>, input: AuditEvent): Promise<string> {
  const event = auditEventSchema.parse(input);
  const id = randomUUID();
  await client.query(
    `INSERT INTO audit_events
      (id, actor_kind, actor_id, action, entity_type, entity_id, request_id, context)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
    [id, event.actorKind, event.actorId ?? null, event.action, event.entityType, event.entityId,
      event.requestId ?? null, JSON.stringify(event.context)],
  );
  return id;
}
