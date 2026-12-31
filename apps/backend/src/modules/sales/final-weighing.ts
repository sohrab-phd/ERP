import { createHash } from 'node:crypto';
import {
  BusinessRejection,
  canonicalJson,
  validIdempotencyKey,
  validUnicode,
  validUuid,
  type CommandContract,
  type CommandDecision,
  type CommandRequest,
  type ExecutionContext,
  type JsonObject,
  type TransactionContext,
} from '@navard/shared-kernel';

export interface FinalWeighingContext {
  actor: ExecutionContext;
  transaction: TransactionContext;
}
export interface FinalWeighingReadyOrder {
  orderId: string;
  customerId: string;
  orderNumber: string;
  products: readonly {
    itemId: string;
    description: string;
    orderedKg?: string;
    referenceKg?: string;
  }[];
  referenceKg?: string;
  referenceKind: 'PRODUCTION_OUTPUT' | 'PACKED_STOCK' | 'MIXED';
  sourceBinding: JsonObject;
}
export interface FinalWeighingRecord {
  orderId: string;
  customerId: string;
  measuredKg: string;
  snapshot: JsonObject;
  evidenceReference?: string;
  issuer: string;
  subject: string;
  recordedAt: string;
}
export interface FinalWeighingStore {
  lock(ctx: FinalWeighingContext, orderId: string): Promise<void>;
  get(
    ctx: FinalWeighingContext,
    orderId: string,
    customerId?: string,
  ): Promise<FinalWeighingRecord | undefined>;
  insert(
    ctx: FinalWeighingContext,
    input: {
      orderId: string;
      customerId: string;
      measuredKg: string;
      snapshot: JsonObject;
      evidenceReference?: string;
    },
  ): Promise<FinalWeighingRecord>;
}
export interface FinalWeighingReadiness {
  lockAndRead(
    ctx: FinalWeighingContext,
    orderId: string,
  ): Promise<FinalWeighingReadyOrder | undefined>;
}
export interface FinalWeighingPolicy {
  current(ctx: FinalWeighingContext): Promise<boolean>;
}
function reject(
  family: 'GUARD_ACTOR' | 'GUARD_STATE' | 'GUARD_CONFLICT' | 'GUARD_INVARIANT',
  message: string,
): never {
  throw new BusinessRejection({ family, message });
}
export function finalWeighingBinding(value: FinalWeighingReadyOrder): string {
  return createHash('sha256')
    .update(canonicalJson(value as unknown as JsonObject))
    .digest('hex');
}
/** Sales-owned evidence only. It never writes inventory or production. */
export class FinalWeighingService {
  constructor(
    private readonly store: FinalWeighingStore,
    private readonly readiness: FinalWeighingReadiness,
    private readonly policy: FinalWeighingPolicy,
  ) {}
  contracts(): CommandContract[] {
    return [
      {
        command: 'RecordFinalWeight',
        version: 1,
        active: true,
        payloadShape: {
          measuredKg: { type: 'scalar' },
          evidenceReference: { type: 'scalar' },
          readinessBinding: { type: 'scalar' },
          lineMeasurements: {
            type: 'array',
            element: {
              type: 'object',
              fields: {
                lineNumber: { type: 'scalar' },
                measuredKg: { type: 'scalar' },
                evidenceReference: { type: 'scalar' },
              },
            },
          },
        },
        preconditionsShape: {},
        execute: (request, actor, tx) => this.record(request, actor, tx),
      },
    ];
  }
  private async current(ctx: FinalWeighingContext) {
    if (
      ctx.actor.actorRole !== 'ACT-WH' ||
      ctx.actor.customerScope !== undefined ||
      ctx.actor.temporary === true ||
      !(await this.policy.current(ctx))
    )
      reject('GUARD_ACTOR', 'Current Warehouse authority required');
  }
  async record(
    request: CommandRequest,
    actor: ExecutionContext,
    transaction: TransactionContext,
  ): Promise<CommandDecision> {
    const ctx = { actor, transaction };
    if (
      request.command !== 'RecordFinalWeight' ||
      request.contract_version !== 1 ||
      request.target.kind !== 'sales-order' ||
      !validUuid(request.target.id) ||
      !validIdempotencyKey(request.idempotency_key) ||
      Object.keys(request.preconditions).length ||
      Object.keys(request.payload).some(
        (k) =>
          !['measuredKg', 'evidenceReference', 'readinessBinding', 'lineMeasurements'].includes(k),
      )
    )
      reject('GUARD_INVARIANT', 'Invalid final weighing command');
    const { measuredKg, evidenceReference, readinessBinding, lineMeasurements } = request.payload;
    if (
      typeof measuredKg !== 'string' ||
      !/^[1-9][0-9]{0,19}$/u.test(measuredKg) ||
      typeof readinessBinding !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(readinessBinding) ||
      (evidenceReference !== undefined &&
        (typeof evidenceReference !== 'string' ||
          !evidenceReference.trim() ||
          !validUnicode(evidenceReference) ||
          /\p{Cc}/u.test(evidenceReference) ||
          [...evidenceReference].length > 128 ||
          Buffer.byteLength(evidenceReference, 'utf8') > 512))
    )
      reject('GUARD_INVARIANT', 'Invalid final measurement');
    await this.current(ctx);
    await this.store.lock(ctx, request.target.id);
    await this.current(ctx);
    if (await this.store.get(ctx, request.target.id))
      reject('GUARD_CONFLICT', 'Final weight already recorded');
    const ready = await this.readiness.lockAndRead(ctx, request.target.id);
    if (!ready || ready.orderId !== request.target.id)
      reject('GUARD_STATE', 'Order not ready for final weighing');
    if (finalWeighingBinding(ready) !== readinessBinding)
      reject('GUARD_CONFLICT', 'Order readiness changed');
    const lines = new Map<number, { measuredKg: string; evidenceReference?: string }>();
    if (lineMeasurements !== undefined) {
      if (!Array.isArray(lineMeasurements) || lineMeasurements.length > ready.products.length)
        reject('GUARD_INVARIANT', 'Invalid independent line measurements');
      for (const raw of lineMeasurements as readonly unknown[]) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw))
          reject('GUARD_INVARIANT', 'Invalid independent line measurement');
        const values = raw as Record<string, unknown>;
        if (
          Object.keys(values).some(
            (key) => !['lineNumber', 'measuredKg', 'evidenceReference'].includes(key),
          )
        )
          reject('GUARD_INVARIANT', 'Invalid independent line measurement');
        const lineNumber = values.lineNumber;
        const lineKg = values.measuredKg;
        const lineEvidence = values.evidenceReference;
        if (
          typeof lineNumber !== 'number' ||
          !Number.isSafeInteger(lineNumber) ||
          lineNumber < 1 ||
          lineNumber > ready.products.length ||
          lines.has(lineNumber) ||
          typeof lineKg !== 'string' ||
          !/^[1-9][0-9]{0,19}$/u.test(lineKg) ||
          (lineEvidence !== undefined &&
            (typeof lineEvidence !== 'string' ||
              !lineEvidence.trim() ||
              !validUnicode(lineEvidence) ||
              /\p{Cc}/u.test(lineEvidence) ||
              [...lineEvidence].length > 128 ||
              Buffer.byteLength(lineEvidence, 'utf8') > 512))
        )
          reject('GUARD_INVARIANT', 'Invalid independent line measurement');
        lines.set(lineNumber, {
          measuredKg: lineKg,
          ...(lineEvidence === undefined ? {} : { evidenceReference: lineEvidence }),
        });
      }
    }
    const referenceKg = ready.referenceKg;
    if (referenceKg !== undefined && !/^[1-9][0-9]{0,19}$/u.test(referenceKg))
      reject('GUARD_STATE', 'Invalid reference weight');
    const ordered = ready.products.map((product) => product.orderedKg);
    const orderedKg =
      ordered.length > 0 &&
      ordered.every((value) => typeof value === 'string' && /^[1-9][0-9]{0,19}$/u.test(value))
        ? ordered.reduce<bigint>((sum, value) => sum + BigInt(value!), 0n).toString()
        : undefined;
    const snapshot = {
      orderNumber: ready.orderNumber,
      products: ready.products.map((product, index) => {
        const measured = lines.get(index + 1);
        if (!measured) return product;
        return {
          ...product,
          measuredKg: measured.measuredKg,
          ...(measured.evidenceReference === undefined
            ? {}
            : { evidenceReference: measured.evidenceReference }),
          ...(product.referenceKg && /^[1-9][0-9]{0,19}$/u.test(product.referenceKg)
            ? {
                measuredDiscrepancyKg: (
                  BigInt(measured.measuredKg) - BigInt(product.referenceKg)
                ).toString(),
              }
            : {}),
          ...(product.orderedKg && /^[1-9][0-9]{0,19}$/u.test(product.orderedKg)
            ? {
                orderedMeasuredDiscrepancyKg: (
                  BigInt(measured.measuredKg) - BigInt(product.orderedKg)
                ).toString(),
              }
            : {}),
        };
      }),
      referenceKind: ready.referenceKind,
      ...(orderedKg === undefined
        ? {}
        : { orderedKg, orderedDiscrepancyKg: (BigInt(measuredKg) - BigInt(orderedKg)).toString() }),
      ...(referenceKg === undefined
        ? {}
        : { referenceKg, discrepancyKg: (BigInt(measuredKg) - BigInt(referenceKg)).toString() }),
      sourceBinding: ready.sourceBinding,
    } as unknown as JsonObject;
    await this.current(ctx);
    const saved = await this.store.insert(ctx, {
      orderId: ready.orderId,
      customerId: ready.customerId,
      measuredKg,
      snapshot,
      ...(evidenceReference === undefined ? {} : { evidenceReference }),
    });
    return {
      outcome: 'accepted',
      factIdentity: saved.orderId,
      event: 'FinalWeightRecorded',
      data: { orderId: saved.orderId, measuredKg: saved.measuredKg, recordedAt: saved.recordedAt },
    };
  }
}
