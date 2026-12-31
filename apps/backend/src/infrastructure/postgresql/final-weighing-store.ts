import type { ExecutionContext, JsonObject, TransactionContext } from '@navard/shared-kernel';
import { transactionClient } from './transaction.js';

export interface FinalWeighingContext {
  actor: ExecutionContext;
  transaction: TransactionContext;
}
export interface FinalWeighingInput {
  orderId: string;
  customerId: string;
  measuredKg: string;
  snapshot: JsonObject;
  evidenceReference?: string;
}
export interface FinalWeighingRecord extends FinalWeighingInput {
  issuer: string;
  subject: string;
  recordedAt: string;
}

type Stored = Omit<FinalWeighingRecord, 'recordedAt'> & { recordedAt: Date };
const columns = `order_id AS "orderId",customer_id AS "customerId",measured_kg::text AS "measuredKg",snapshot,evidence_reference AS "evidenceReference",issuer,subject,recorded_at AS "recordedAt"`;
function fromRow(row: Stored): FinalWeighingRecord {
  return {
    orderId: row.orderId,
    customerId: row.customerId,
    measuredKg: row.measuredKg,
    snapshot: row.snapshot,
    ...(row.evidenceReference == null ? {} : { evidenceReference: row.evidenceReference }),
    issuer: row.issuer,
    subject: row.subject,
    recordedAt: row.recordedAt.toISOString(),
  };
}

/** Sales-owned evidence only. Callers must authorize and verify readiness before insert. */
export class PostgresFinalWeighingStore {
  async lock(ctx: FinalWeighingContext, orderId: string): Promise<void> {
    await transactionClient(ctx.transaction).query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
      [
        JSON.stringify([
          'sales-order',
          ctx.actor.installationId,
          ctx.actor.authorityScopeId,
          orderId,
        ]),
      ],
    );
  }

  async get(
    ctx: FinalWeighingContext,
    orderId: string,
    customerId?: string,
  ): Promise<FinalWeighingRecord | undefined> {
    const result = await transactionClient(ctx.transaction).query<Stored>(
      `SELECT ${columns} FROM sales.final_weighing WHERE installation_id=$1 AND authority_scope=$2 AND order_id=$3 AND ($4::uuid IS NULL OR customer_id=$4)`,
      [ctx.actor.installationId, ctx.actor.authorityScopeId, orderId, customerId ?? null],
    );
    return result.rows[0] ? fromRow(result.rows[0]) : undefined;
  }

  async insert(ctx: FinalWeighingContext, input: FinalWeighingInput): Promise<FinalWeighingRecord> {
    const result = await transactionClient(ctx.transaction).query<Stored>(
      `INSERT INTO sales.final_weighing(installation_id,authority_scope,order_id,customer_id,measured_kg,snapshot,evidence_reference,issuer,subject) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9) RETURNING ${columns}`,
      [
        ctx.actor.installationId,
        ctx.actor.authorityScopeId,
        input.orderId,
        input.customerId,
        input.measuredKg,
        JSON.stringify(input.snapshot),
        input.evidenceReference ?? null,
        ctx.actor.principal.issuer,
        ctx.actor.principal.subject,
      ],
    );
    return fromRow(result.rows[0]!);
  }
}
