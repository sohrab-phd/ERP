import { validateLineageCapacity } from './lineage.js';
import { createHash, randomUUID } from 'node:crypto';
import {
  BusinessRejection,
  TechnicalError,
  canonicalJson,
  freezeJson,
  parseBoundedJson,
  isJsonObject,
  validateContext,
  validUuid,
  validIdempotencyKey,
  validUnicode,
  type JsonObject,
  type JsonValue,
  type GuardFamily,
  type CommandContract,
  type CommandDecision,
  type CommandRequest,
  type ExecutionContext,
  type TransactionContext,
  type FieldShape,
} from '@navard/shared-kernel';
import {
  validStationIdentity,
  routePredecessor,
  routeLeaf,
  type ProductionContext,
  type ProductionOrder,
  type PlanningMaterialBasis,
  type ProductionOperation,
  type MaterialAllocation,
  type ProductionFact,
  type ProductionStore,
  type ProductionInventoryPort,
  type ProductionDemandPort,
  type ProductionPolicy,
  type ProductionBatch,
  type ProductionOutput,
  type StationInstruction,
  type StationInstructionRevision,
  type ProductionMaterial,
} from './contracts.js';
const instructionCommands = [
  'SetStationInstruction',
  'BeginStationInstruction',
  'ConfirmStationInstruction',
  'BlockStationInstruction',
  'ResolveStationInstruction',
  'ClassifyStationMaterial',
];
const stationBlocks = [
  'MATERIAL_MISMATCH',
  'MACHINE_FAILURE',
  'INCOMPLETE_INSTRUCTION',
  'SPECIFICATION_INFEASIBLE',
  'TECHNICAL',
  'QUALITY',
  'OTHER',
];
const orderCommands = [
  'DraftProductionOrder',
  'PlanProductionOrder',
  'ReleaseProductionOrder',
  'StartProductionOrder',
  'CompleteOperationPartial',
  'CompleteProductionOrder',
  'CloseProductionOrder',
];
const allocationCommands = [
  'AllocateProductionMaterial',
  'PlanMaterialAllocation',
  'AssignMaterialAllocation',
  'IssueAllocatedMaterial',
  'ReleaseMaterialAllocation',
];
const operationCommands = [
  'StartProductionOperation',
  'CompleteProductionOperation',
  'RecordStationEntry',
  'RecordStationReferral',
  'DispatchStationTask',
  'AuthorizeStationTaskResumption',
  'DeclareStationCompletion',
  ...instructionCommands,
];
const responsibilityCommands = ['SetStationResponsibility', 'EndStationResponsibility'];
const fulfillmentCommands = ['DeclareProductionFulfillment'];
export const productionCommands = [
  ...orderCommands,
  ...allocationCommands,
  ...operationCommands,
  ...responsibilityCommands,
  ...fulfillmentCommands,
];
const commands = productionCommands;
export function productionTarget(
  command: string,
):
  | 'production-order'
  | 'production-operation'
  | 'material-allocation'
  | 'station-assignment'
  | 'sales-order' {
  if (!commands.includes(command)) reject('GUARD_INVARIANT', 'Unknown Production command');
  return fulfillmentCommands.includes(command)
    ? 'sales-order'
    : responsibilityCommands.includes(command)
      ? 'station-assignment'
      : allocationCommands.includes(command)
        ? 'material-allocation'
        : operationCommands.includes(command)
          ? 'production-operation'
          : 'production-order';
}
export function productionRole(command: string): 'ACT-PLAN' | 'ACT-OP' {
  if (!commands.includes(command)) reject('GUARD_INVARIANT', 'Unknown Production command');
  return [
    'StartProductionOrder',
    'CompleteOperationPartial',
    'CompleteProductionOrder',
    'StartProductionOperation',
    'CompleteProductionOperation',
    'RecordStationEntry',
    'DeclareStationCompletion',
    'BeginStationInstruction',
    'ConfirmStationInstruction',
    'BlockStationInstruction',
  ].includes(command)
    ? 'ACT-OP'
    : 'ACT-PLAN';
}
const scale = 10n ** 18n;
function reject(family: GuardFamily, message: string): never {
  throw new BusinessRejection({ family, message });
}
function exact(value: JsonObject, names: readonly string[]): void {
  if (Object.keys(value).some((key) => !names.includes(key)))
    reject('GUARD_INVARIANT', 'Unexpected Production field');
}
function id(value: unknown): asserts value is string {
  if (!validUuid(value)) reject('GUARD_INVARIANT', 'Invalid Production identity');
}
function kg(value: unknown): bigint {
  if (
    typeof value !== 'string' ||
    !/^(0|[1-9][0-9]{0,19})(?:\.([0-9]{1,18}))?$/u.test(value) ||
    value.endsWith('\n')
  )
    reject('GUARD_INVARIANT', 'Invalid exact kg');
  const [whole, fraction = ''] = value.split('.');
  const n = BigInt(whole!) * scale + BigInt(fraction.padEnd(18, '0'));
  if (n <= 0n) reject('GUARD_INVARIANT', 'Production kg must be positive');
  return n;
}
function exactKg(value: unknown): string {
  const amount = kg(value);
  const fraction = (amount % scale).toString().padStart(18, '0').replace(/0+$/u, '');
  return (amount / scale).toString() + (fraction ? '.' + fraction : '');
}
function planningMaterialBasis(value: unknown): PlanningMaterialBasis {
  if (value === undefined)
    reject('GUARD_STATE', 'Dimensional demand requires a documented planned input weight');
  if (!value || typeof value !== 'object' || Array.isArray(value))
    reject('GUARD_INVARIANT', 'Invalid planned input material basis');
  const raw = value as JsonObject;
  exact(raw, ['plannedInputKg', 'basis']);
  const basis = raw.basis;
  if (
    typeof basis !== 'string' ||
    !basis.trim() ||
    !validUnicode(basis) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(basis) ||
    [...basis].length > 1000 ||
    Buffer.byteLength(basis) > 3000
  )
    reject('GUARD_INVARIANT', 'A valid technical basis is required for planned input weight');
  return { plannedInputKg: exactKg(raw.plannedInputKg), basis: basis.trim() };
}
function checkRouteVersion(expected: unknown, current: number): void {
  if (expected === undefined) return;
  if (
    typeof expected !== 'number' ||
    !Number.isInteger(expected) ||
    expected < 0 ||
    expected > 2147483647
  )
    reject('GUARD_INVARIANT', 'Invalid expected route revision');
  if (expected !== current) reject('GUARD_CONFLICT', 'Production route revision changed');
}
function frozen<T>(value: T): T {
  return freezeJson(parseBoundedJson(canonicalJson(value as JsonObject))) as T;
}
function text(value: unknown): asserts value is string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    !validUnicode(value) ||
    /[\u0000-\u001f\u007f]/u.test(value) ||
    Buffer.byteLength(value) > 128
  )
    reject('GUARD_INVARIANT', 'Invalid material kind');
}
function list(value: JsonValue | undefined, max = 32): readonly JsonValue[] {
  if (!Array.isArray(value) || value.length > max)
    reject('GUARD_INVARIANT', 'Invalid bounded Production list');
  return value as readonly JsonValue[];
}
function object(value: JsonValue): JsonObject {
  if (!isJsonObject(value)) reject('GUARD_INVARIANT', 'Invalid Production record');
  return value;
}
function ids(value: JsonValue | undefined): readonly string[] {
  const result = list(value).map((value) => {
    id(value);
    return value;
  });
  if (new Set(result).size !== result.length)
    reject('GUARD_INVARIANT', 'Duplicate Production identity');
  return result;
}
function stationText(value: unknown, max = 480): string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    !validUnicode(value) ||
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(value) ||
    [...value].length > max
  )
    reject('GUARD_INVARIANT', 'Invalid work instruction text');
  return value.trim();
}
function pieceCount(value: unknown): string {
  if (typeof value !== 'string' || !/^[1-9][0-9]{0,19}$/u.test(value) || value.endsWith('\n'))
    reject('GUARD_INVARIANT', 'Invalid observed or expected piece count');
  return value;
}
function instructionVersion(value: unknown, allowZero = false): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < (allowZero ? 0 : 1) ||
    value > 2147483647
  )
    reject('GUARD_INVARIANT', 'Invalid work instruction revision');
  return value;
}
function requireBlockedEvent(
  value: unknown,
  event: { kind: string; eventId: string } | undefined,
): void {
  if (
    typeof value !== 'string' ||
    !/^[1-9][0-9]{0,18}$/u.test(value) ||
    (value.length === 19 && value > '9223372036854775807') ||
    event?.kind !== 'BLOCKED' ||
    event.eventId !== value
  )
    reject('GUARD_CONFLICT', 'Blocked work report changed; refresh and review it again');
}
function parseStationInstruction(value: JsonValue | undefined): StationInstruction {
  if (value === undefined) reject('GUARD_INVARIANT', 'Work instruction required');
  const raw = object(value);
  exact(raw, ['description', 'mode', 'input', 'maxInputKg', 'output', 'notes']);
  const { mode } = raw;
  if ((mode !== 'PROCESS' && mode !== 'TRANSFORM') || raw.input === undefined)
    reject('GUARD_INVARIANT', 'Invalid work instruction mode or source');
  const input = object(raw.input);
  exact(input, ['kind', 'unitIds']);
  if (
    (input.kind !== 'ISSUED' && input.kind !== 'PREDECESSOR') ||
    (input.kind === 'PREDECESSOR' && input.unitIds !== undefined)
  )
    reject('GUARD_INVARIANT', 'Work instruction source is invalid');
  const unitIds = input.unitIds === undefined ? undefined : ids(input.unitIds);
  if (unitIds && (!unitIds.length || unitIds.length > 16))
    reject('GUARD_INVARIANT', 'Invalid original material selection');
  if (mode === 'TRANSFORM' && (raw.output === undefined || raw.maxInputKg === undefined))
    reject('GUARD_INVARIANT', 'Transformation needs an input limit and approved output');
  if (mode === 'PROCESS' && raw.maxInputKg !== undefined)
    reject('GUARD_INVARIANT', 'Processing without transformation has no consumption authorization');
  const result: StationInstruction = {
    mode,
    description: stationText(raw.description),
    input: { kind: input.kind, ...(unitIds ? { unitIds } : {}) },
    ...(raw.notes !== undefined ? { notes: stationText(raw.notes) } : {}),
    ...(raw.maxInputKg !== undefined ? { maxInputKg: exactKg(raw.maxInputKg) } : {}),
  };
  if (raw.output === undefined) return result;
  const output = object(raw.output);
  exact(output, ['kind', 'description', 'dimensionsMm', 'pieces', 'locationId']);
  const { kind, locationId } = output;
  if (typeof kind !== 'string' || !['COIL', 'SHEET', 'ANGLE', 'BEAM', 'OTHER'].includes(kind))
    reject('GUARD_INVARIANT', 'Invalid approved output kind');
  if (locationId !== undefined) id(locationId);
  const dimensionsMm: NonNullable<StationInstruction['output']>['dimensionsMm'] = {};
  if (output.dimensionsMm !== undefined) {
    const dimensions = object(output.dimensionsMm);
    exact(dimensions, ['thickness', 'width', 'length']);
    for (const key of ['thickness', 'width', 'length'] as const) {
      const amount = dimensions[key];
      if (amount === undefined) continue;
      if (
        typeof amount !== 'string' ||
        !/^(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,6})?$/u.test(amount) ||
        amount.endsWith('\n') ||
        !/[1-9]/u.test(amount)
      )
        reject('GUARD_INVARIANT', 'Invalid output dimensions in millimetres');
      dimensionsMm[key] = amount;
    }
  }
  return {
    ...result,
    output: {
      kind,
      description: stationText(output.description),
      ...(Object.keys(dimensionsMm).length ? { dimensionsMm } : {}),
      ...(output.pieces !== undefined ? { pieces: pieceCount(output.pieces) } : {}),
      ...(locationId !== undefined ? { locationId } : {}),
    },
  };
}
function snapshot(supplied: ProductionContext): ProductionContext {
  validateContext(supplied.actor);
  const actor =
    Object.isFrozen(supplied.actor) && Object.isFrozen(supplied.actor.principal)
      ? supplied.actor
      : Object.freeze({
          ...supplied.actor,
          principal: Object.freeze({ ...supplied.actor.principal }),
        });
  return Object.freeze({
    actor,
    transaction: supplied.transaction,
    request: frozen(supplied.request),
  });
}
function publicRecord(
  value: ProductionOrder | ProductionOperation | MaterialAllocation,
  planning = false,
): JsonObject {
  const record = Object.fromEntries(
    Object.entries(value).filter(
      ([name]) => name !== 'orderBinding' && (planning || name !== 'materialBasis'),
    ),
  );
  return frozen<JsonObject>(record);
}
interface Admission {
  actor: ExecutionContext;
  request: string;
  orderId: string;
  unitIds?: readonly string[];
  batch?: ProductionBatch;
}
interface ReleaseAdmission {
  readonly actor: ExecutionContext;
  readonly request: string;
  readonly salesOrderId: string;
  readonly productionOrderId: string;
  readonly itemId: string;
}
/** Production source/lifecycle owner. Inventory alone performs identity and quantity mutations. */
export class ProductionService {
  private readonly admissions = new WeakMap<TransactionContext, Admission>();
  private readonly releases = new WeakMap<TransactionContext, ReleaseAdmission>();
  constructor(
    private readonly store: ProductionStore,
    private readonly inventory: ProductionInventoryPort,
    private readonly demand: ProductionDemandPort,
    private readonly policy: ProductionPolicy,
  ) {}
  contracts(): CommandContract[] {
    const scalar = { type: 'scalar' as const };
    const arr = { type: 'array' as const, element: scalar };
    const record = (fields: Record<string, FieldShape>) => ({
      type: 'array' as const,
      element: { type: 'object' as const, fields },
    });
    const fields = (value: Record<string, FieldShape>) => ({
      type: 'object' as const,
      fields: value,
    });
    const shapes: Record<string, Record<string, FieldShape>> = {
      SetStationResponsibility: {
        station: scalar,
        operatorAccountId: scalar,
        expectedAssignmentId: scalar,
      },
      EndStationResponsibility: {},
      DeclareProductionFulfillment: { lines: record({ itemId: scalar, evidenceBinding: scalar }) },
      DraftProductionOrder: {
        salesOrderId: scalar,
        itemId: scalar,
        initialOnly: scalar,
        initialMaterial: fields({ allocationId: scalar, unitId: scalar, kg: scalar }),
        initialMaterials: record({ allocationId: scalar, unitId: scalar, kg: scalar }),
        materialBasis: { type: 'object', fields: { plannedInputKg: scalar, basis: scalar } },
      },
      PlanProductionOrder: {
        route: record({ id: scalar, station: scalar, branchId: scalar }),
        branches: record({ id: scalar, name: scalar, requestedPieces: scalar }),
        expectedRouteVersion: scalar,
      },
      ReleaseProductionOrder: { expectedRouteVersion: scalar },
      PlanMaterialAllocation: { productionOrderId: scalar, kg: scalar },
      AllocateProductionMaterial: { productionOrderId: scalar, unitId: scalar, kg: scalar },
      AssignMaterialAllocation: { unitId: scalar },
      IssueAllocatedMaterial: { expectedUnitId: scalar, expectedPhysicalKg: scalar },
      RecordStationReferral: { nextOperationId: scalar },
      DispatchStationTask: { nextOperationId: scalar, expectedRouteVersion: scalar },
      AuthorizeStationTaskResumption: { nextOperationId: scalar, expectedRouteVersion: scalar },
      SetStationInstruction: {
        expectedRevision: scalar,
        expectedBlockedEventId: scalar,
        instruction: fields({
          description: scalar,
          mode: scalar,
          input: fields({ kind: scalar, unitIds: arr }),
          maxInputKg: scalar,
          notes: scalar,
          output: fields({
            kind: scalar,
            description: scalar,
            pieces: scalar,
            locationId: scalar,
            dimensionsMm: fields({ thickness: scalar, width: scalar, length: scalar }),
          }),
        }),
      },
      BeginStationInstruction: { revision: scalar },
      ConfirmStationInstruction: {
        revision: scalar,
        inputs: record({ unitId: scalar, kg: scalar }),
        output: fields({ kg: scalar, pieces: scalar }),
        remainder: record({ sourceUnitId: scalar, kg: scalar }),
      },
      ClassifyStationMaterial: {
        revision: scalar,
        expectedResultEventId: scalar,
        residuals: record({ sourceUnitId: scalar, kg: scalar }),
        scraps: record({ sourceUnitId: scalar, kg: scalar }),
      },
      BlockStationInstruction: {
        revision: scalar,
        reasonCode: scalar,
        reason: scalar,
        observations: scalar,
      },
      ResolveStationInstruction: {
        revision: scalar,
        reason: scalar,
        expectedBlockedEventId: scalar,
      },
      CompleteProductionOperation: {
        inputs: record({ unitId: scalar, kg: scalar }),
        outputs: record({
          unitId: scalar,
          kg: scalar,
          kind: scalar,
          locationId: scalar,
          sourceUnitIds: arr,
        }),
        residuals: record({
          unitId: scalar,
          kg: scalar,
          kind: scalar,
          locationId: scalar,
          sourceUnitId: scalar,
        }),
        scraps: record({ kg: scalar, sourceUnitId: scalar }),
        finalizeUnitIds: arr,
      },
    };
    return commands.map((command) => ({
      command,
      version: 1,
      active: true,
      payloadShape: shapes[command] ?? {},
      preconditionsShape: {},
      execute: (r, a, t) => this.execute(r, a, t),
      constraintRejections: {
        production_order_pkey: () =>
          Promise.resolve({
            family: 'GUARD_ACTOR' as const,
            message: 'Production order unavailable',
          }),
        operation_pkey: () =>
          Promise.resolve({
            family: 'GUARD_CONFLICT' as const,
            message: 'Operation identity already exists',
          }),
        allocation_pkey: () =>
          Promise.resolve({
            ...(command === 'AllocateProductionMaterial'
              ? { family: 'GUARD_ACTOR' as const, message: 'Allocation unavailable' }
              : {
                  family: 'GUARD_CONFLICT' as const,
                  message: 'Allocation identity already exists',
                }),
          }),
      },
    }));
  }
  /** Owner read used under the shared Sales-order lock for initial review rejection. */
  async hasSalesOrder(ctx: ProductionContext, salesOrderId: string): Promise<boolean> {
    await this.authorize(ctx, 'ACT-PLAN');
    id(salesOrderId);
    if (!this.store.hasOrderForSales) throw new TechnicalError('incompatible');
    return this.store.hasOrderForSales(ctx, salesOrderId);
  }
  private async fulfillmentLine(
    ctx: ProductionContext,
    salesOrderId: string,
    itemId: string,
    orderBinding: string,
  ) {
    if (
      !this.store.fulfillmentOrders ||
      !this.store.fulfillmentDeclaration ||
      !this.store.stationEvent ||
      !this.inventory.closureReady
    )
      throw new TechnicalError('incompatible');
    const declared = await this.store.fulfillmentDeclaration(ctx, salesOrderId, itemId);
    const orders = await this.store.fulfillmentOrders(ctx, salesOrderId, itemId);
    const evidenceOrders: JsonObject[] = [];
    const summaries: {
      orderId: string;
      state: string;
      operationCount: number;
      completedOperations: number;
      finalProductFacts: number;
      materialResolved: boolean;
      finalOutputKg?: string;
    }[] = [];
    let eligible = orders.length > 0 && !declared;
    let incompleteWork = false;
    let materialUnresolved = false;
    for (const order of orders) {
      const operations = await this.store.operations(ctx, order.id);
      const facts = await this.store.facts(ctx, order.id);
      const allocations = await this.store.allocations(ctx, order.id);
      let materialResolved = true;
      if (
        !['COMPLETED', 'CLOSED'].includes(order.state) ||
        order.orderBinding !== orderBinding ||
        !operations.length ||
        operations.some((op) => op.state !== 'COMPLETED') ||
        !facts.some(
          (fact) =>
            (fact.kind === 'OUTPUT' && fact.data.disposition === 'FINAL') ||
            fact.kind === 'FINALIZED',
        )
      ) {
        incompleteWork = true;
        eligible = false;
      }
      if (allocations.some((a) => ['PLANNED', 'ASSIGNED'].includes(a.state))) {
        materialUnresolved = true;
        materialResolved = false;
        eligible = false;
      }
      const operationEvidence: JsonObject[] = [];
      for (const operation of operations) {
        const instruction = await this.store.stationInstruction?.(ctx, operation);
        const event = await this.store.stationEvent(ctx, operation);
        if (instruction && event?.kind !== 'RESULT') {
          incompleteWork = true;
          eligible = false;
        }
        operationEvidence.push({
          id: operation.id,
          state: operation.state,
          stationEventId: event?.eventId ?? null,
        });
      }
      const units = [
        ...new Set([
          ...allocations.flatMap((row) =>
            row.state === 'ISSUED' && row.unitId ? [row.unitId] : [],
          ),
          ...facts.flatMap((row) =>
            row.kind === 'OUTPUT' && row.data.disposition === 'WIP' && validUuid(row.data.unitId)
              ? [row.data.unitId]
              : [],
          ),
        ]),
      ];
      for (let index = 0; index < units.length; index += 32)
        if (!(await this.inventory.closureReady(ctx, order.id, units.slice(index, index + 32)))) {
          materialUnresolved = true;
          materialResolved = false;
          eligible = false;
        }
      const finalUnits = new Map<string, bigint>();
      let outputUsable = true;
      const finalizations = facts.filter((fact) => fact.kind === 'FINALIZED');
      for (const finalization of finalizations) {
        const unit = finalization.data.unitId;
        if (
          !validUuid(unit) ||
          finalizations.filter((fact) => fact.data.unitId === unit).length !== 1 ||
          facts.filter(
            (fact) =>
              fact.kind === 'OUTPUT' &&
              fact.data.disposition === 'WIP' &&
              fact.data.unitId === unit,
          ).length !== 1
        )
          outputUsable = false;
      }
      for (const fact of facts) {
        if (fact.kind !== 'OUTPUT') continue;
        const finalized =
          fact.data.disposition === 'WIP' &&
          facts.some(
            (other) => other.kind === 'FINALIZED' && other.data.unitId === fact.data.unitId,
          );
        if (fact.data.disposition !== 'FINAL' && !finalized) continue;
        if (
          !validUuid(fact.data.unitId) ||
          typeof fact.data.kg !== 'string' ||
          !/^[1-9][0-9]{0,19}$/u.test(fact.data.kg) ||
          finalUnits.has(fact.data.unitId)
        ) {
          outputUsable = false;
          continue;
        }
        finalUnits.set(fact.data.unitId, BigInt(fact.data.kg));
      }
      const finalOutputKg =
        outputUsable && finalUnits.size
          ? [...finalUnits.values()].reduce((sum, value) => sum + value, 0n).toString()
          : undefined;
      if (finalOutputKg === undefined) {
        incompleteWork = true;
        eligible = false;
      }
      summaries.push({
        orderId: order.id,
        state: order.state,
        operationCount: operations.length,
        completedOperations: operations.filter((operation) => operation.state === 'COMPLETED')
          .length,
        finalProductFacts: facts.filter(
          (fact) =>
            (fact.kind === 'OUTPUT' && fact.data.disposition === 'FINAL') ||
            fact.kind === 'FINALIZED',
        ).length,
        materialResolved,
        ...(finalOutputKg === undefined ? {} : { finalOutputKg }),
      });
      evidenceOrders.push({
        orderId: order.id,
        state: order.state,
        routeVersion: order.routeVersion,
        operations: operationEvidence,
        factIds: facts.map((fact) => fact.id).sort(),
        allocations: allocations
          .map((allocation) => ({
            id: allocation.id,
            state: allocation.state,
            unitId: allocation.unitId ?? null,
            kg: allocation.kg,
          }))
          .sort((a, b) => a.id.localeCompare(b.id)),
      });
    }
    const evidence = { orders: evidenceOrders } as JsonObject;
    const evidenceBinding = createHash('sha256')
      .update(canonicalJson({ salesOrderId, itemId, orderBinding, evidence }))
      .digest('hex');
    return {
      itemId,
      declared: !!declared,
      eligible,
      ...(!eligible
        ? {
            reason: declared
              ? 'DECLARED'
              : !orders.length
                ? 'NO_ORDERS'
                : incompleteWork
                  ? 'INCOMPLETE_WORK'
                  : materialUnresolved
                    ? 'MATERIAL_UNRESOLVED'
                    : 'INCOMPLETE_WORK',
          }
        : {}),
      orders: summaries,
      ...(eligible ? { evidenceBinding } : {}),
      evidence,
    };
  }
  async fulfillmentPreview(ctx: ProductionContext, salesOrderId: string) {
    await this.authorize(ctx, 'ACT-PLAN');
    id(salesOrderId);
    const demand = await this.demand.demand(ctx, salesOrderId, ctx.actor.customerScope!);
    if (!demand || demand.customerId !== ctx.actor.customerScope)
      reject('GUARD_ACTOR', 'Production demand unavailable');
    const lines = [];
    for (const item of demand.items) {
      const line = await this.fulfillmentLine(ctx, salesOrderId, item.id, demand.binding);
      lines.push({
        itemId: line.itemId,
        declared: line.declared,
        eligible: line.eligible,
        orders: line.orders,
        ...(line.reason === undefined ? {} : { reason: line.reason }),
        ...(line.evidenceBinding === undefined ? {} : { evidenceBinding: line.evidenceBinding }),
        type: item.type,
        ...(item.demandedKg === undefined
          ? { requestedPieces: item.requestedPieces }
          : { demandedKg: item.demandedKg }),
      });
    }
    await this.authorize(ctx, 'ACT-PLAN');
    return { salesOrderId, lines };
  }
  private async declareFulfillment(ctx: ProductionContext): Promise<CommandDecision> {
    await this.authorize(ctx, 'ACT-PLAN');
    exact(ctx.request.payload, ['lines']);
    const raw = list(ctx.request.payload.lines, 8);
    if (!raw.length) reject('GUARD_INVARIANT', 'Select at least one production demand line');
    const lines = raw.map((entry) => {
      const value = object(entry);
      exact(value, ['itemId', 'evidenceBinding']);
      id(value.itemId);
      if (
        typeof value.evidenceBinding !== 'string' ||
        !/^[a-f0-9]{64}$/u.test(value.evidenceBinding)
      )
        reject('GUARD_INVARIANT', 'Invalid production evidence binding');
      return { itemId: value.itemId, evidenceBinding: value.evidenceBinding };
    });
    if (new Set(lines.map((line) => line.itemId)).size !== lines.length)
      reject('GUARD_INVARIANT', 'Duplicate demand line');
    await this.store.lockSalesOrder(ctx, ctx.request.target.id);
    await this.authorize(ctx, 'ACT-PLAN');
    const demand = await this.demand.demand(ctx, ctx.request.target.id, ctx.actor.customerScope!);
    if (
      !demand ||
      demand.customerId !== ctx.actor.customerScope ||
      lines.some((line) => !demand.items.some((item) => item.id === line.itemId))
    )
      reject('GUARD_ACTOR', 'Production demand unavailable');
    if (!this.store.saveFulfillmentDeclaration) throw new TechnicalError('incompatible');
    const ready: { itemId: string; evidence: JsonObject }[] = [];
    for (const line of lines) {
      const current = await this.fulfillmentLine(ctx, demand.id, line.itemId, demand.binding);
      if (current.declared || !current.eligible)
        reject('GUARD_STATE', 'Production demand is not eligible for declaration');
      if (current.evidenceBinding !== line.evidenceBinding)
        reject('GUARD_CONFLICT', 'Production evidence changed');
      ready.push({ itemId: line.itemId, evidence: current.evidence });
    }
    await this.authorize(ctx, 'ACT-PLAN');
    for (const line of ready)
      await this.store.saveFulfillmentDeclaration(
        ctx,
        demand.id,
        line.itemId,
        demand.binding,
        line.evidence,
      );
    return {
      outcome: 'accepted',
      factIdentity: demand.id,
      event: 'ProductionFulfillmentDeclared',
      data: {
        salesOrderId: demand.id,
        customerId: demand.customerId,
        itemIds: ready.map((line) => line.itemId),
      },
    };
  }
  private async authorize(ctx: ProductionContext, role?: 'ACT-PLAN' | 'ACT-OP'): Promise<void> {
    if (
      ctx.actor.temporary === true ||
      (!validUuid(ctx.actor.customerScope) &&
        !(
          responsibilityCommands.includes(ctx.request.command) && ctx.actor.actorRole === 'ACT-PLAN'
        )) ||
      !['ACT-PLAN', 'ACT-OP'].includes(ctx.actor.actorRole) ||
      (role && ctx.actor.actorRole !== role) ||
      !(await this.policy.current(ctx))
    )
      reject('GUARD_ACTOR', 'Current individual Production permission required');
  }
  private async order(ctx: ProductionContext, idValue: string): Promise<ProductionOrder> {
    const value = await this.store.order(ctx, idValue);
    if (!value || value.customerId !== ctx.actor.customerScope)
      reject('GUARD_ACTOR', 'Production order unavailable');
    await this.authorize(ctx);
    return value;
  }
  private async lock(ctx: ProductionContext, initial: ProductionOrder): Promise<ProductionOrder> {
    await this.store.lockSalesOrder(ctx, initial.salesOrderId);
    await this.store.lockOrder(ctx, initial.id);
    const value = await this.order(ctx, initial.id);
    if (!this.store.fulfillmentDeclaration) throw new TechnicalError('incompatible');
    if (await this.store.fulfillmentDeclaration(ctx, value.salesOrderId, value.itemId))
      reject('GUARD_STATE', 'Production demand has been declared complete');
    const demand = await this.demand.demand(ctx, value.salesOrderId, value.customerId);
    const item = demand?.items.find((line) => line.id === value.itemId);
    if (
      !demand ||
      demand.customerId !== value.customerId ||
      demand.binding !== value.orderBinding ||
      !item
    )
      reject('GUARD_CONFLICT', 'Confirmed MAKE demand changed');
    if (item.requestedPieces !== undefined) planningMaterialBasis(value.materialBasis);
    return value;
  }
  private result(
    ctx: ProductionContext,
    value: ProductionOrder | ProductionOperation | MaterialAllocation,
    event: string,
    from?: string,
  ): CommandDecision {
    return {
      outcome: 'accepted',
      factIdentity: value.id,
      ...(from ? { sourceState: from } : {}),
      targetState: value.state,
      event,
      data: frozen({
        ...publicRecord(value, ctx.actor.actorRole === 'ACT-PLAN'),
        customerId: ctx.actor.customerScope!,
      }),
    };
  }
  private async writeFact(
    ctx: ProductionContext,
    order: ProductionOrder,
    op: ProductionOperation,
    kind: ProductionFact['kind'],
    data: JsonObject,
  ): Promise<string> {
    const factId = randomUUID();
    await this.store.fact(ctx, {
      id: factId,
      productionOrderId: order.id,
      operationId: op.id,
      kind,
      data: frozen(data),
      actor: { ...ctx.actor.principal, role: ctx.actor.actorRole },
    });
    return factId;
  }
  async execute(
    request: CommandRequest,
    actor: ExecutionContext,
    transaction: TransactionContext,
  ): Promise<CommandDecision> {
    const ctx = snapshot({ request, actor, transaction }),
      r = ctx.request;
    const kind = fulfillmentCommands.includes(r.command)
      ? 'sales-order'
      : responsibilityCommands.includes(r.command)
        ? 'station-assignment'
        : allocationCommands.includes(r.command)
          ? 'material-allocation'
          : operationCommands.includes(r.command)
            ? 'production-operation'
            : 'production-order';
    if (
      !commands.includes(r.command) ||
      r.contract_version !== 1 ||
      r.target.kind !== kind ||
      !validUuid(r.target.id) ||
      !validIdempotencyKey(r.idempotency_key) ||
      Object.keys(r.preconditions).length
    )
      reject('GUARD_INVARIANT', 'Invalid Production command');
    if (r.command === 'CompleteProductionOperation')
      reject('GUARD_ACTOR', 'Complete through the assigned workstation instruction');
    if (instructionCommands.includes(r.command)) return this.stationCommand(ctx);
    if (responsibilityCommands.includes(r.command)) {
      await this.authorize(ctx, 'ACT-PLAN');
      if (!this.store.manageStationResponsibility) throw new TechnicalError('incompatible');
      const value = await this.store.manageStationResponsibility(ctx);
      return {
        outcome: 'accepted',
        event:
          r.command === 'SetStationResponsibility'
            ? 'StationResponsibilityAssigned'
            : 'StationResponsibilityEnded',
        factIdentity: value.assignmentId,
        data: frozen(value),
      };
    }
    if (
      actor.actorRole === 'ACT-OP' &&
      this.policy.canOperateStation &&
      r.command !== 'RecordStationEntry'
    )
      reject('GUARD_ACTOR', 'Use the assigned workstation instruction');
    await this.authorize(ctx);
    if (r.command === 'DeclareProductionFulfillment') return this.declareFulfillment(ctx);
    if (r.command === 'DraftProductionOrder') return this.draft(ctx);
    if (r.command === 'DispatchStationTask' || r.command === 'AuthorizeStationTaskResumption')
      return this.dispatchTask(ctx);
    if (r.command === 'AllocateProductionMaterial') return this.allocateMaterial(ctx);
    if (r.command === 'PlanMaterialAllocation') return this.planAllocation(ctx);
    if (allocationCommands.includes(r.command)) return this.allocation(ctx);
    if (operationCommands.includes(r.command)) return this.operation(ctx);
    return this.advanceOrder(ctx);
  }
  private async draft(ctx: ProductionContext): Promise<CommandDecision> {
    await this.authorize(ctx, 'ACT-PLAN');
    exact(ctx.request.payload, [
      'salesOrderId',
      'itemId',
      'materialBasis',
      'initialOnly',
      'initialMaterial',
      'initialMaterials',
    ]);
    const { salesOrderId, itemId, materialBasis, initialOnly } = ctx.request.payload;
    id(salesOrderId);
    id(itemId);
    if (initialOnly !== undefined && initialOnly !== true)
      reject('GUARD_INVARIANT', 'Invalid initial production order request');
    await this.store.lockSalesOrder(ctx, salesOrderId);
    await this.store.lockOrder(ctx, ctx.request.target.id);
    await this.authorize(ctx, 'ACT-PLAN');
    if (!this.store.fulfillmentDeclaration) throw new TechnicalError('incompatible');
    if (await this.store.fulfillmentDeclaration(ctx, salesOrderId, itemId))
      reject('GUARD_STATE', 'Production demand has been declared complete');
    const demand = await this.demand.demand(ctx, salesOrderId, ctx.actor.customerScope!);
    const item = demand?.items.find((line) => line.id === itemId);
    if (!demand || demand.customerId !== ctx.actor.customerScope || !item)
      reject('GUARD_ACTOR', 'Confirmed MAKE demand unavailable');
    const verifiedBasis =
      item.requestedPieces !== undefined ? planningMaterialBasis(materialBasis) : undefined;
    if (item.requestedPieces === undefined && materialBasis !== undefined)
      reject('GUARD_INVARIANT', 'Legacy weighed demand already supplies its quantity basis');
    const previous = await this.store.order(ctx, ctx.request.target.id);
    if (previous)
      reject(
        previous.salesOrderId === salesOrderId &&
          previous.itemId === itemId &&
          previous.materialBasis?.plannedInputKg === verifiedBasis?.plannedInputKg &&
          previous.materialBasis?.basis === verifiedBasis?.basis
          ? 'GUARD_IDEMPOTENT_DUP'
          : 'GUARD_CONFLICT',
        'Production identity already exists',
      );
    // The Sales-order advisory lock already held above linearizes all draft
    // creation against other order commands, including this scoped line lookup.
    if (initialOnly === true) {
      if (!this.store.hasUnfinishedOrderForLine) throw new TechnicalError('incompatible');
      if (await this.store.hasUnfinishedOrderForLine(ctx, salesOrderId, itemId))
        reject('GUARD_CONFLICT', 'Continue the existing production order for this Sales line');
    }
    const value: ProductionOrder = {
      id: ctx.request.target.id,
      salesOrderId,
      itemId,
      customerId: demand.customerId,
      orderBinding: demand.binding,
      ...(verifiedBasis ? { materialBasis: verifiedBasis } : {}),
      state: 'DRAFT',
      routeVersion: 0,
      route: [],
    };
    await this.store.saveOrder(ctx, value, true);
    if (
      ctx.request.payload.initialMaterial !== undefined &&
      ctx.request.payload.initialMaterials !== undefined
    )
      reject('GUARD_INVARIANT', 'Choose one initial material representation');
    const initialMaterials =
      ctx.request.payload.initialMaterials === undefined
        ? ctx.request.payload.initialMaterial === undefined
          ? []
          : [ctx.request.payload.initialMaterial]
        : list(ctx.request.payload.initialMaterials, 16);
    if (ctx.request.payload.initialMaterials !== undefined && !initialMaterials.length)
      reject('GUARD_INVARIANT', 'Initial materials must not be empty');
    const selectedUnits = new Set<string>();
    for (const raw of initialMaterials) {
      const material = object(raw);
      exact(material, ['allocationId', 'unitId', 'kg']);
      id(material.allocationId);
      id(material.unitId);
      if (selectedUnits.has(material.unitId))
        reject('GUARD_INVARIANT', 'Duplicate initial material unit');
      selectedUnits.add(material.unitId);
      await this.allocateMaterial(
        {
          ...ctx,
          request: {
            ...ctx.request,
            target: { kind: 'material-allocation', id: material.allocationId },
            payload: {
              productionOrderId: value.id,
              unitId: material.unitId ?? null,
              kg: material.kg ?? null,
            },
          },
        },
        true,
      );
    }
    return this.result(ctx, value, 'ProductionOrderDrafted');
  }
  private async advanceOrder(ctx: ProductionContext): Promise<CommandDecision> {
    const c = ctx.request.command;
    await this.authorize(
      ctx,
      ['StartProductionOrder', 'CompleteOperationPartial'].includes(c)
        ? 'ACT-OP'
        : c === 'CompleteProductionOrder'
          ? undefined
          : 'ACT-PLAN',
    );
    const value = await this.lock(ctx, await this.order(ctx, ctx.request.target.id));
    const from = value.state;
    if (c === 'PlanProductionOrder') {
      exact(ctx.request.payload, ['route', 'branches', 'expectedRouteVersion']);
      if (!['DRAFT', 'PLANNED'].includes(from))
        reject('GUARD_STATE', 'Only unreleased order can be planned');
      checkRouteVersion(ctx.request.payload.expectedRouteVersion, value.routeVersion);
      const route = list(ctx.request.payload.route, 16).map((raw) => {
        const row = object(raw);
        exact(row, ['id', 'station', 'branchId']);
        id(row.id);
        if (row.branchId !== undefined) id(row.branchId);
        if (!validStationIdentity(row.station))
          reject('GUARD_INVARIANT', 'Unknown factory Station');
        return {
          id: row.id,
          station: row.station,
          ...(row.branchId !== undefined ? { branchId: row.branchId } : {}),
        };
      });
      if (!route.length || new Set(route.map((row) => row.id)).size !== route.length)
        reject('GUARD_INVARIANT', 'Route requires unique operation identities');
      if (
        this.store.validateActiveStations &&
        !(await this.store.validateActiveStations(
          ctx,
          route.map((row) => row.station),
        ))
      )
        reject('GUARD_INVARIANT', 'Route requires active configured stations');
      const branches =
        ctx.request.payload.branches === undefined
          ? undefined
          : list(ctx.request.payload.branches, 4).map((raw) => {
              const branch = object(raw);
              exact(branch, ['id', 'name', 'requestedPieces']);
              id(branch.id);
              const name = stationText(branch.name, 80);
              return { id: branch.id, name, requestedPieces: pieceCount(branch.requestedPieces) };
            });
      if (branches) {
        const demand = await this.demand.demand(ctx, value.salesOrderId, value.customerId);
        const requested = demand?.items.find((item) => item.id === value.itemId)?.requestedPieces;
        if (
          branches.length < 2 ||
          new Set(branches.map((row) => row.id)).size !== branches.length ||
          !requested ||
          branches.reduce((sum, row) => sum + BigInt(row.requestedPieces), 0n) !==
            BigInt(requested) ||
          route.some((row) => !branches.some((branch) => branch.id === row.branchId)) ||
          branches.some((branch) => !route.some((row) => row.branchId === branch.id))
        )
          reject(
            'GUARD_INVARIANT',
            'Independent branches must divide the dimensional demand exactly and each contain stations',
          );
      } else if (route.some((row) => row.branchId !== undefined))
        reject('GUARD_INVARIANT', 'Branch definitions required');
      if (canonicalJson(route).equals(canonicalJson(value.route)))
        reject('GUARD_IDEMPOTENT_DUP', 'Route already planned');
      for (const row of route)
        if (await this.store.operation(ctx, row.id))
          reject('GUARD_CONFLICT', 'Route revision requires fresh operation identities');
      const updated: ProductionOrder = {
        ...value,
        routeVersion: value.routeVersion + 1,
        route,
        ...(branches ? { branches } : {}),
        state: 'PLANNED',
      };
      if (!branches) delete updated.branches;
      await this.store.saveOrder(ctx, updated);
      for (const [index, row] of route.entries())
        await this.store.saveOperation(
          ctx,
          {
            id: row.id,
            productionOrderId: value.id,
            index,
            station: row.station,
            state: 'PLANNED',
          },
          true,
        );
      return this.result(ctx, updated, 'ProductionOrderPlanned', from);
    }
    exact(ctx.request.payload, c === 'ReleaseProductionOrder' ? ['expectedRouteVersion'] : []);
    const operations = await this.store.operations(ctx, value.id);
    if (
      (this.policy.canOperateStation || value.branches) &&
      ['CompleteProductionOrder', 'CloseProductionOrder'].includes(c)
    ) {
      if (!this.store.stationEvent || !this.inventory.closureReady)
        throw new TechnicalError('incompatible');
      for (const op of operations)
        if (
          op.state !== 'COMPLETED' ||
          ((await this.store.stationInstruction?.(ctx, op)) &&
            (await this.store.stationEvent(ctx, op))?.kind !== 'RESULT')
        )
          reject(
            'GUARD_STATE',
            'Every station needs an authoritative completed result before order reconciliation',
          );
      if (value.branches) {
        for (const branch of value.branches) {
          const leaf = value.route.filter((row) => row.branchId === branch.id).at(-1);
          const result = leaf
            ? await this.store.stationEvent(
                ctx,
                operations.find((op) => op.id === leaf.id)!,
              )
            : undefined;
          if (result?.kind !== 'RESULT' || result.data.actualPieces !== branch.requestedPieces)
            reject('GUARD_STATE', 'Every independent branch must reconcile its actual piece share');
        }
      }
      const facts = await this.store.facts(ctx, value.id),
        allocations = await this.store.allocations(ctx, value.id);
      const units = [
        ...new Set([
          ...allocations.flatMap((row) =>
            row.state === 'ISSUED' && row.unitId ? [row.unitId] : [],
          ),
          ...facts.flatMap((row) =>
            row.kind === 'OUTPUT' && row.data.disposition === 'WIP' && validUuid(row.data.unitId)
              ? [row.data.unitId]
              : [],
          ),
        ]),
      ];
      for (let index = 0; index < units.length; index += 32)
        if (!(await this.inventory.closureReady(ctx, value.id, units.slice(index, index + 32))))
          reject(
            'GUARD_STATE',
            'Issued material or WIP remains in production custody; managerial reconciliation is required',
          );
    }
    let state: ProductionOrder['state'];
    let event: string;
    if (c === 'ReleaseProductionOrder') {
      if (from === 'RELEASED') reject('GUARD_IDEMPOTENT_DUP', 'Order already released');
      if (from !== 'PLANNED' || !value.route.length)
        reject('GUARD_STATE', 'Planned route required');
      checkRouteVersion(ctx.request.payload.expectedRouteVersion, value.routeVersion);
      if (this.policy.canOperateStation || value.branches) {
        if (!this.store.stationInstruction) throw new TechnicalError('incompatible');
        for (const op of operations)
          if (!(await this.store.stationInstruction(ctx, op)))
            reject('GUARD_STATE', 'Work instruction required for Station ' + op.station);
        if (value.branches) await this.validateBranchInstructions(ctx, value, operations);
      }
      if (this.releases.has(ctx.transaction)) throw new TechnicalError('incompatible');
      this.releases.set(
        ctx.transaction,
        Object.freeze({
          actor: ctx.actor,
          request: canonicalJson(ctx.request as unknown as JsonObject).toString('utf8'),
          salesOrderId: value.salesOrderId,
          productionOrderId: value.id,
          itemId: value.itemId,
        }),
      );
      try {
        await this.demand.start(ctx, value.salesOrderId, value.id, value.itemId);
      } finally {
        this.releases.delete(ctx.transaction);
      }
      await this.authorize(ctx, 'ACT-PLAN');
      state = 'RELEASED';
      event = 'ProductionOrderReleased';
    } else if (c === 'StartProductionOrder') {
      if (from === 'IN_PROGRESS') reject('GUARD_IDEMPOTENT_DUP', 'Order already started');
      if (from !== 'RELEASED') reject('GUARD_STATE', 'Released order required');
      state = 'IN_PROGRESS';
      event = 'ProductionOrderInProgress';
    } else if (c === 'CompleteOperationPartial') {
      if (from === 'PARTIALLY_COMPLETED')
        reject('GUARD_IDEMPOTENT_DUP', 'Order already partially completed');
      if (
        from !== 'IN_PROGRESS' ||
        !operations.some((op) => op.state === 'COMPLETED') ||
        operations.every((op) => op.state === 'COMPLETED')
      )
        reject('GUARD_STATE', 'Completed and remaining operations required');
      state = 'PARTIALLY_COMPLETED';
      event = 'ProductionOrderPartiallyCompleted';
    } else if (c === 'CompleteProductionOrder') {
      if (from === 'COMPLETED') reject('GUARD_IDEMPOTENT_DUP', 'Order already completed');
      if (
        !['IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(from) ||
        !operations.length ||
        operations.some((op) => op.state !== 'COMPLETED')
      )
        reject('GUARD_STATE', 'All route operations must complete');
      state = 'COMPLETED';
      event = 'ProductionOrderCompleted';
    } else if (c === 'CloseProductionOrder') {
      if (from === 'CLOSED') reject('GUARD_IDEMPOTENT_DUP', 'Order already closed');
      if (from !== 'COMPLETED') reject('GUARD_STATE', 'Completed order required');
      state = 'CLOSED';
      event = 'ProductionOrderClosed';
    } else throw new TechnicalError('incompatible');
    const updated = { ...value, state };
    await this.store.saveOrder(ctx, updated);
    return this.result(ctx, updated, event, from);
  }
  private async planAllocation(
    ctx: ProductionContext,
    attachUnit?: string,
    initialReview = false,
  ): Promise<CommandDecision> {
    await this.authorize(ctx, 'ACT-PLAN');
    exact(ctx.request.payload, ['productionOrderId', 'kg']);
    const { productionOrderId, kg: amount } = ctx.request.payload;
    id(productionOrderId);
    kg(amount);
    const order = await this.lock(ctx, await this.order(ctx, productionOrderId));
    if (
      !(initialReview && order.state === 'DRAFT') &&
      !['PLANNED', 'RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state)
    )
      reject('GUARD_STATE', 'Production plan required');
    const old = await this.store.allocation(ctx, ctx.request.target.id);
    if (old)
      reject(
        old.productionOrderId === order.id &&
          old.kg === amount &&
          (attachUnit === undefined || old.unitId === attachUnit)
          ? 'GUARD_IDEMPOTENT_DUP'
          : 'GUARD_CONFLICT',
        'Allocation identity already exists',
      );
    const value: MaterialAllocation = {
      id: ctx.request.target.id,
      productionOrderId: order.id,
      kg: amount as string,
      state: 'PLANNED',
    };
    await this.store.saveAllocation(ctx, value, true);
    return this.result(ctx, value, 'MaterialAllocationPlanned');
  }
  /** Existing plan and attach transitions share the command transaction and savepoint. */
  private async allocateMaterial(
    ctx: ProductionContext,
    initialReview = false,
  ): Promise<CommandDecision> {
    const { productionOrderId, unitId, kg: amount } = ctx.request.payload;
    exact(ctx.request.payload, ['productionOrderId', 'unitId', 'kg']);
    id(productionOrderId);
    id(unitId);
    kg(amount);
    await this.planAllocation(
      {
        ...ctx,
        request: {
          ...ctx.request,
          command: 'PlanMaterialAllocation',
          payload: { productionOrderId, kg: amount ?? null },
        },
      },
      unitId,
      initialReview,
    );
    return this.allocation(
      {
        ...ctx,
        request: { ...ctx.request, command: 'AssignMaterialAllocation', payload: { unitId } },
      },
      initialReview,
    );
  }
  private async allocation(
    ctx: ProductionContext,
    initialReview = false,
  ): Promise<CommandDecision> {
    await this.authorize(ctx, 'ACT-PLAN');
    const initial = await this.store.allocation(ctx, ctx.request.target.id);
    if (!initial) reject('GUARD_ACTOR', 'Allocation unavailable');
    const order = await this.lock(ctx, await this.order(ctx, initial.productionOrderId));
    const value = await this.store.allocation(ctx, initial.id);
    if (!value) throw new TechnicalError('incompatible');
    const c = ctx.request.command;
    let updated: MaterialAllocation;
    if (c === 'AssignMaterialAllocation') {
      exact(ctx.request.payload, ['unitId']);
      const unitId = ctx.request.payload.unitId;
      id(unitId);
      if (value.state === 'ASSIGNED')
        reject(
          value.unitId === unitId ? 'GUARD_IDEMPOTENT_DUP' : 'GUARD_CONFLICT',
          'Allocation already assigned',
        );
      if (
        value.state !== 'PLANNED' ||
        (!(initialReview && order.state === 'DRAFT') &&
          !['PLANNED', 'RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state))
      )
        reject('GUARD_STATE', 'Unissued planned allocation required');
      const [material] = await this.inventory.inspect(ctx, order.id, [unitId]);
      if (!material || material.state !== 'AVAILABLE' || kg(value.kg) > kg(material.kg))
        reject('GUARD_INVARIANT', 'Allocation exceeds available material');
      updated = { ...value, unitId, state: 'ASSIGNED' };
    } else if (c === 'IssueAllocatedMaterial') {
      exact(ctx.request.payload, ['expectedUnitId', 'expectedPhysicalKg']);
      const { expectedUnitId, expectedPhysicalKg } = ctx.request.payload;
      let reviewedKg: bigint | undefined;
      if (expectedUnitId !== undefined || expectedPhysicalKg !== undefined) {
        id(expectedUnitId);
        reviewedKg = kg(expectedPhysicalKg);
      }
      if (value.state === 'ISSUED') reject('GUARD_IDEMPOTENT_DUP', 'Allocation already issued');
      if (
        value.state !== 'ASSIGNED' ||
        !value.unitId ||
        !['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state)
      )
        reject('GUARD_STATE', 'Released assigned allocation required');
      if (expectedUnitId !== undefined && expectedUnitId !== value.unitId)
        reject('GUARD_CONFLICT', 'Assigned material differs from issue review');
      const entry: Admission = {
        actor: ctx.actor,
        request: canonicalJson(ctx.request as unknown as JsonObject).toString('utf8'),
        orderId: order.id,
        unitIds: [value.unitId],
      };
      this.admissions.set(ctx.transaction, entry);
      try {
        const [material] = await this.inventory.issue(ctx, order.id, [value.unitId]);
        if (!material || material.unitId !== value.unitId) throw new TechnicalError('incompatible');
        const actualKg = kg(material.kg);
        if (reviewedKg !== undefined && actualKg !== reviewedKg)
          reject('GUARD_CONFLICT', 'Physical material weight changed since issue review');
        if (kg(value.kg) > actualKg) reject('GUARD_INVARIANT', 'Allocation exceeds issued stock');
      } finally {
        this.admissions.delete(ctx.transaction);
      }
      updated = { ...value, state: 'ISSUED' };
    } else {
      exact(ctx.request.payload, []);
      if (value.state === 'RELEASED') reject('GUARD_IDEMPOTENT_DUP', 'Allocation already released');
      if (!['PLANNED', 'ASSIGNED'].includes(value.state))
        reject('GUARD_STATE', 'Issued allocation requires later compensation');
      updated = { ...value, state: 'RELEASED' };
    }
    await this.store.saveAllocation(ctx, updated);
    return this.result(
      ctx,
      updated,
      c === 'AssignMaterialAllocation'
        ? 'MaterialAllocationAssigned'
        : c === 'IssueAllocatedMaterial'
          ? 'MaterialAllocationIssued'
          : 'MaterialAllocationReleased',
      value.state,
    );
  }
  private async requireDispatch(
    ctx: ProductionContext,
    order: ProductionOrder,
    target: ProductionOperation,
    operations: readonly ProductionOperation[],
  ) {
    const predecessor = routePredecessor(order, target.id);
    if (!predecessor) return;
    const previous = operations.find((op) => op.id === predecessor.id);
    if (!previous || previous.state !== 'COMPLETED')
      reject('GUARD_STATE', 'Predecessor task must complete');
    if (!this.store.hasTaskDispatch) throw new TechnicalError('incompatible');
    if (!(await this.store.hasTaskDispatch(ctx, order, previous, target)))
      reject('GUARD_STATE', 'Manager dispatch is required for this task');
  }
  private async dispatchTask(ctx: ProductionContext): Promise<CommandDecision> {
    await this.authorize(ctx, 'ACT-PLAN');
    exact(ctx.request.payload, ['nextOperationId', 'expectedRouteVersion']);
    const next = ctx.request.payload.nextOperationId;
    id(next);
    if (ctx.request.payload.expectedRouteVersion === undefined)
      reject('GUARD_INVARIANT', 'Route revision required');
    const initial = await this.store.operation(ctx, ctx.request.target.id);
    if (!initial) reject('GUARD_ACTOR', 'Task unavailable');
    const order = await this.lock(ctx, await this.order(ctx, initial.productionOrderId));
    checkRouteVersion(ctx.request.payload.expectedRouteVersion, order.routeVersion);
    if (!['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state))
      reject('GUARD_STATE', 'Released order required');
    const operations = await this.store.operations(ctx, order.id);
    const predecessor = operations.find((op) => op.id === initial.id);
    const target = operations.find((op) => op.id === next);
    if (!predecessor || !target || routePredecessor(order, target.id)?.id !== predecessor.id)
      reject('GUARD_INVARIANT', 'Target must be the next task in the same branch');
    const resumption = ctx.request.command === 'AuthorizeStationTaskResumption';
    if (
      predecessor.state !== 'COMPLETED' ||
      target.state !== (resumption ? 'IN_PROGRESS' : 'PLANNED')
    )
      reject('GUARD_STATE', 'Completed predecessor and matching target state required');
    if (order.branches) {
      if (!this.store.stationEvent) throw new TechnicalError('incompatible');
      if ((await this.store.stationEvent(ctx, predecessor))?.kind !== 'RESULT')
        reject('GUARD_STATE', 'Operator task completion must be reported');
    }
    if (!this.store.hasTaskDispatch || !this.store.saveTaskDispatch)
      throw new TechnicalError('incompatible');
    if (await this.store.hasTaskDispatch(ctx, order, predecessor, target))
      reject('GUARD_IDEMPOTENT_DUP', 'Task already dispatched');
    await this.store.saveTaskDispatch(
      ctx,
      order,
      predecessor,
      target,
      resumption ? 'RESUMPTION' : 'DISPATCH',
    );
    return this.result(
      ctx,
      predecessor,
      resumption ? 'StationTaskResumptionAuthorized' : 'StationTaskDispatched',
    );
  }
  private async operation(ctx: ProductionContext): Promise<CommandDecision> {
    const c = ctx.request.command;
    await this.authorize(ctx, c === 'RecordStationReferral' ? 'ACT-PLAN' : 'ACT-OP');
    const initial = await this.store.operation(ctx, ctx.request.target.id);
    if (!initial) reject('GUARD_ACTOR', 'Operation unavailable');
    const order = await this.lock(ctx, await this.order(ctx, initial.productionOrderId));
    if (order.branches && c !== 'RecordStationEntry')
      reject('GUARD_STATE', 'Independent branches require approved workstation instructions');
    const value = await this.store.operation(ctx, initial.id);
    if (!value || !order.route.some((row) => row.id === value.id))
      reject('GUARD_STATE', 'Operation is not in current route');
    if (ctx.actor.actorRole === 'ACT-OP' && this.policy.canOperateStation)
      await this.authorizeStation(ctx, value);
    const operations = await this.store.operations(ctx, order.id);
    if (c !== 'RecordStationReferral') await this.requireDispatch(ctx, order, value, operations);
    if (['RecordStationEntry', 'RecordStationReferral', 'DeclareStationCompletion'].includes(c)) {
      if (
        !['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state) ||
        (value.state === 'COMPLETED' && c !== 'RecordStationReferral')
      )
        reject('GUARD_STATE', 'Live Station activity required');
      if (c === 'RecordStationReferral') {
        exact(ctx.request.payload, ['nextOperationId']);
        const next = ctx.request.payload.nextOperationId;
        id(next);
        if (!operations.some((op) => op.id === next && op.index === value.index + 1))
          reject('GUARD_INVARIANT', 'Referral requires next route Station');
      } else exact(ctx.request.payload, []);
      const kind =
        c === 'RecordStationEntry'
          ? 'ENTRY'
          : c === 'RecordStationReferral'
            ? 'REFERRAL'
            : 'DECLARATION';
      await this.writeFact(ctx, order, value, kind, ctx.request.payload);
      return this.result(
        ctx,
        value,
        c === 'RecordStationEntry'
          ? 'StationEntryRecorded'
          : c === 'RecordStationReferral'
            ? 'StationReferralRecorded'
            : 'StationCompletionDeclared',
      );
    }
    if (c === 'StartProductionOperation') {
      exact(ctx.request.payload, []);
      if (value.state === 'IN_PROGRESS')
        reject('GUARD_IDEMPOTENT_DUP', 'Operation already started');
      if (
        value.state !== 'PLANNED' ||
        !['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state) ||
        operations.some((op) => op.index < value.index && op.state !== 'COMPLETED')
      )
        reject('GUARD_STATE', 'Prior required route operations must complete');
      const updated = { ...value, state: 'IN_PROGRESS' as const };
      await this.store.saveOperation(ctx, updated);
      return this.result(ctx, updated, 'ProductionOperationStarted', value.state);
    }
    if (value.state === 'COMPLETED')
      reject('GUARD_CONFLICT', 'Production operation already posted');
    if (
      value.state !== 'IN_PROGRESS' ||
      !['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state)
    )
      reject('GUARD_STATE', 'Started operation required');
    return this.complete(ctx, order, value);
  }
  private async stationCommand(ctx: ProductionContext): Promise<CommandDecision> {
    const command = ctx.request.command;
    const role =
      command === 'SetStationInstruction' ||
      command === 'ResolveStationInstruction' ||
      command === 'ClassifyStationMaterial'
        ? 'ACT-PLAN'
        : 'ACT-OP';
    await this.authorize(ctx, role);
    const initial = await this.store.operation(ctx, ctx.request.target.id);
    if (!initial) reject('GUARD_ACTOR', 'Workstation instruction unavailable');
    const order = await this.lock(ctx, await this.order(ctx, initial.productionOrderId));
    const op = await this.store.operation(ctx, initial.id);
    if (!op || order.route[op.index]?.id !== op.id || order.route[op.index]?.station !== op.station)
      reject('GUARD_STATE', 'Workstation instruction is outside the current route');
    if (role === 'ACT-OP') await this.authorizeStation(ctx, op);
    if (
      !this.store.stationInstruction ||
      !this.store.saveStationInstruction ||
      !this.store.stationEvent ||
      !this.store.saveStationEvent
    )
      throw new TechnicalError('incompatible');
    const instruction = await this.store.stationInstruction(ctx, op);
    const event = await this.store.stationEvent(ctx, op);
    const payload = ctx.request.payload;
    if (event?.kind === 'RESULT_REPORTED' && command !== 'ClassifyStationMaterial')
      reject('GUARD_STATE', 'Reported material awaits manager classification');
    if (command === 'SetStationInstruction') {
      exact(payload, ['expectedRevision', 'instruction', 'expectedBlockedEventId']);
      const expected = instructionVersion(payload.expectedRevision, true);
      if (expected !== (instruction?.revision ?? 0))
        reject('GUARD_CONFLICT', 'Work instruction revision changed');
      if (op.state === 'COMPLETED' || ['COMPLETED', 'CLOSED'].includes(order.state))
        reject('GUARD_STATE', 'Completed work instructions are immutable');
      if (!['DRAFT', 'PLANNED'].includes(order.state)) {
        if (instruction) requireBlockedEvent(payload.expectedBlockedEventId, event);
        const facts = await this.store.facts(ctx, order.id);
        if (
          facts.some(
            (fact) =>
              fact.operationId === op.id &&
              ['CONSUMPTION', 'OUTPUT', 'RESIDUAL', 'SCRAP', 'FINALIZED'].includes(fact.kind),
          )
        )
          reject('GUARD_STATE', 'Work with posted material requires separate reconciliation');
      }
      const plan = parseStationInstruction(payload.instruction);
      if (!routePredecessor(order, op.id) && plan.input.kind === 'PREDECESSOR')
        reject('GUARD_INVARIANT', 'The first workstation cannot select a predecessor');
      if (plan.output && routeLeaf(order, op.id)) {
        const demand = await this.demand.demand(ctx, order.salesOrderId, order.customerId);
        if (demand?.items.find((item) => item.id === order.itemId)?.type !== plan.output.kind)
          reject('GUARD_INVARIANT', 'Final work instruction must match the approved demand kind');
      }
      const revision = instructionVersion(expected + 1);
      await this.store.saveStationInstruction(ctx, op, { ...plan, revision });
      if (order.branches)
        await this.validateBranchInstructions(
          ctx,
          order,
          await this.store.operations(ctx, order.id),
        );
      return this.result(ctx, op, 'StationInstructionRecorded');
    }
    const revision = instructionVersion(payload.revision);
    if (!instruction || instruction.revision !== revision)
      reject('GUARD_CONFLICT', 'Current work instruction revision required');
    if (
      !['RELEASED', 'IN_PROGRESS', 'PARTIALLY_COMPLETED'].includes(order.state) ||
      op.state === 'COMPLETED'
    )
      reject('GUARD_STATE', 'Open released workstation operation required');
    if (command === 'ResolveStationInstruction') {
      exact(payload, ['revision', 'reason', 'expectedBlockedEventId']);
      requireBlockedEvent(payload.expectedBlockedEventId, event);
      await this.store.saveStationEvent(ctx, op, revision, 'RESOLVED', {
        reason: stationText(payload.reason),
      });
      return this.result(ctx, op, 'StationInstructionResolved');
    }
    const operations = await this.store.operations(ctx, order.id);
    if (
      operations.length !== order.route.length ||
      operations.some(
        (step) =>
          step.index < op.index &&
          order.route[step.index]?.branchId === order.route[op.index]?.branchId &&
          step.state !== 'COMPLETED',
      )
    )
      reject('GUARD_STATE', 'Prior workstation result must be completed first');
    if (role === 'ACT-OP') await this.requireDispatch(ctx, order, op, operations);
    if (event?.kind === 'BLOCKED')
      reject('GUARD_STATE', 'Blocked instruction requires Production Planning resolution');
    if (command === 'BlockStationInstruction') {
      exact(payload, ['revision', 'reasonCode', 'reason', 'observations']);
      if (typeof payload.reasonCode !== 'string' || !stationBlocks.includes(payload.reasonCode))
        reject('GUARD_INVARIANT', 'Invalid blocked instruction reason');
      await this.store.saveStationEvent(ctx, op, revision, 'BLOCKED', {
        reasonCode: payload.reasonCode,
        reason: stationText(payload.reason),
        started: op.state === 'IN_PROGRESS',
        ...(payload.observations !== undefined
          ? { observations: stationText(payload.observations, 1000) }
          : {}),
      });
      return this.result(ctx, op, 'StationInstructionBlocked');
    }
    if (command === 'ClassifyStationMaterial') {
      exact(payload, ['revision', 'expectedResultEventId', 'residuals', 'scraps']);
      if (event?.kind !== 'RESULT_REPORTED' || payload.expectedResultEventId !== event.eventId)
        reject('GUARD_CONFLICT', 'Reported material result changed');
      const actuals = object(event.data.actuals ?? null);
      const reported = list(actuals.remainder ?? [], 16).map((raw) => object(raw));
      const residuals = list(payload.residuals ?? [], 16).map((raw) => object(raw));
      const scraps = list(payload.scraps ?? [], 16).map((raw) => object(raw));
      const sumBySource = (rows: readonly JsonObject[]) => {
        const sums = new Map<string, bigint>();
        for (const row of rows) {
          exact(row, ['sourceUnitId', 'kg']);
          id(row.sourceUnitId);
          const amount = kg(row.kg);
          if (amount % scale !== 0n)
            reject('GUARD_INVARIANT', 'Measured weight must use whole kilograms');
          sums.set(row.sourceUnitId, (sums.get(row.sourceUnitId) ?? 0n) + amount);
        }
        return sums;
      };
      const expected = sumBySource(reported),
        classified = sumBySource([...residuals, ...scraps]);
      if (
        expected.size !== classified.size ||
        [...expected].some(([source, amount]) => classified.get(source) !== amount)
      )
        reject(
          'GUARD_INVARIANT',
          'Classification must equal the reported remainder for every source',
        );
      const materials = await this.stationMaterials(ctx, order, op, operations, instruction);
      const classifiedContext: ProductionContext = {
        ...ctx,
        request: {
          ...ctx.request,
          payload: {
            revision,
            inputs: actuals.inputs!,
            output: actuals.output!,
            remainder: residuals,
            scrap: scraps,
          },
        },
      };
      return this.confirmStation(
        classifiedContext,
        order,
        op,
        operations,
        instruction,
        materials,
        true,
        event.eventId,
      );
    }
    const materials = await this.stationMaterials(ctx, order, op, operations, instruction);
    if (command === 'BeginStationInstruction') {
      exact(payload, ['revision']);
      if (op.state !== 'PLANNED')
        reject('GUARD_IDEMPOTENT_DUP', 'Workstation operation already started');
      const started = await this.startStation(ctx, order, op);
      return this.result(ctx, started, 'StationInstructionStarted', 'PLANNED');
    }
    return this.confirmStation(ctx, order, op, operations, instruction, materials);
  }
  private async authorizeStation(ctx: ProductionContext, op: ProductionOperation) {
    if (!(await this.policy.canOperateStation?.(ctx, op.station)))
      reject('GUARD_ACTOR', 'Current workstation authorization required');
    if (
      !this.store.holdsStationResponsibility ||
      !(await this.store.holdsStationResponsibility(ctx, op.station))
    )
      reject('GUARD_ACTOR', 'Current operational station responsibility required');
  }
  private async validateBranchInstructions(
    ctx: ProductionContext,
    order: ProductionOrder,
    operations: readonly ProductionOperation[],
  ) {
    const owners = new Map<string, string>();
    for (const op of operations) {
      const branchId = order.route[op.index]?.branchId;
      const branch = order.branches?.find((row) => row.id === branchId);
      if (!branch) reject('GUARD_INVARIANT', 'Every parallel operation requires a demand branch');
      const instruction = await this.store.stationInstruction?.(ctx, op);
      if (!instruction) continue;
      if (instruction.input.kind === 'ISSUED') {
        if (!instruction.input.unitIds?.length)
          reject(
            'GUARD_INVARIANT',
            'Independent branches require explicit physical material assignments',
          );
        for (const unitId of instruction.input.unitIds) {
          if (owners.has(unitId) && owners.get(unitId) !== branch.id)
            reject(
              'GUARD_CONFLICT',
              'A physical material unit cannot belong to independent branches',
            );
          owners.set(unitId, branch.id);
        }
      }
      if (routeLeaf(order, op.id) && instruction.output?.pieces !== branch.requestedPieces)
        reject('GUARD_INVARIANT', 'Final station instruction must match its branch piece share');
    }
  }
  private async startStation(
    ctx: ProductionContext,
    order: ProductionOrder,
    op: ProductionOperation,
  ) {
    if (order.state === 'RELEASED')
      await this.store.saveOrder(ctx, { ...order, state: 'IN_PROGRESS' });
    if (op.state === 'IN_PROGRESS') return op;
    const started = { ...op, state: 'IN_PROGRESS' as const };
    await this.store.saveOperation(ctx, started);
    return started;
  }
  private async stationMaterials(
    ctx: ProductionContext,
    order: ProductionOrder,
    op: ProductionOperation,
    operations: readonly ProductionOperation[],
    instruction: StationInstruction,
  ) {
    let units: readonly string[];
    if (instruction.input.kind === 'ISSUED') {
      const allocations = await this.store.allocations(ctx, order.id);
      const assigned = new Set(
        allocations.flatMap((row) => (row.state === 'ISSUED' && row.unitId ? [row.unitId] : [])),
      );
      units = instruction.input.unitIds ?? [...assigned];
      if (units.some((unit) => !assigned.has(unit)))
        reject('GUARD_STATE', 'Assigned workstation material has not been issued');
    } else {
      const predecessor = operations.find((step) => step.id === routePredecessor(order, op.id)?.id);
      if (!predecessor || predecessor.state !== 'COMPLETED')
        reject('GUARD_STATE', 'Predecessor material is unavailable');
      const result = await this.store.stationEvent?.(ctx, predecessor);
      units =
        result?.kind === 'RESULT'
          ? ids(result.data.handoffUnitIds)
          : (await this.store.facts(ctx, order.id)).flatMap((fact) =>
              fact.operationId === predecessor.id &&
              fact.kind === 'OUTPUT' &&
              fact.data.disposition === 'WIP' &&
              validUuid(fact.data.unitId)
                ? [fact.data.unitId]
                : [],
            );
    }
    if (!units.length || units.length > 16)
      reject('GUARD_STATE', 'Workstation instruction needs eligible physical material');
    const material = await this.inventory.inspect(ctx, order.id, units);
    if (
      material.length !== units.length ||
      new Set(material.map((item) => item.unitId)).size !== units.length ||
      material.some(
        (row) =>
          !units.includes(row.unitId) ||
          !['ISSUED_TO_PRODUCTION', 'PARTIALLY_CONSUMED'].includes(row.state),
      )
    )
      reject('GUARD_STATE', 'Workstation instruction material has no current production custody');
    return material;
  }
  private async confirmStation(
    ctx: ProductionContext,
    order: ProductionOrder,
    op: ProductionOperation,
    operations: readonly ProductionOperation[],
    instruction: StationInstructionRevision,
    materials: readonly ProductionMaterial[],
    classified = false,
    reportEventId?: string,
  ): Promise<CommandDecision> {
    const payload = ctx.request.payload;
    const final = routeLeaf(order, op.id);
    let handoffUnitIds: readonly string[] = materials.map((row) => row.unitId);
    let actualPieces: string | undefined;
    const materialById = new Map(materials.map((row) => [row.unitId, row]));
    let facts: JsonObject = {
      inputs: [],
      outputs: [],
      residuals: [],
      scraps: [],
      finalizeUnitIds: [],
    };
    if (instruction.mode === 'PROCESS') {
      exact(payload, ['revision']);
      const predecessor = operations.find((step) => step.id === routePredecessor(order, op.id)?.id);
      const previousResult = predecessor
        ? await this.store.stationEvent?.(ctx, predecessor)
        : undefined;
      if (previousResult?.kind === 'RESULT' && typeof previousResult.data.actualPieces === 'string')
        actualPieces = previousResult.data.actualPieces;
      if (
        order.branches &&
        final &&
        actualPieces !==
          order.branches.find((branch) => branch.id === order.route[op.index]?.branchId)
            ?.requestedPieces
      )
        reject('GUARD_STATE', 'Final processing must preserve the measured branch piece quantity');
      if (instruction.output && materials.some((row) => row.kind !== instruction.output?.kind))
        reject('GUARD_STATE', 'Processing cannot change the approved physical material kind');
      if (final && instruction.input.kind === 'PREDECESSOR') {
        const wip = (await this.store.facts(ctx, order.id)).filter(
          (fact) =>
            fact.kind === 'OUTPUT' &&
            fact.data.disposition === 'WIP' &&
            validUuid(fact.data.unitId) &&
            materialById.has(fact.data.unitId),
        );
        if (wip.length && !instruction.output)
          reject(
            'GUARD_STATE',
            'Final processing needs an approved output specification for existing WIP',
          );
        facts = { ...facts, finalizeUnitIds: wip.map((fact) => fact.data.unitId!) };
      }
    } else {
      exact(
        payload,
        classified
          ? ['revision', 'inputs', 'output', 'remainder', 'scrap']
          : ['revision', 'inputs', 'output', 'remainder'],
      );
      if (!instruction.output || !instruction.maxInputKg || payload.output === undefined)
        reject('GUARD_INVARIANT', 'Actual transformation result is required');
      const inputs = list(payload.inputs, 16).map((value) => {
        const row = object(value);
        exact(row, ['unitId', 'kg']);
        id(row.unitId);
        if (!materialById.has(row.unitId))
          reject('GUARD_ACTOR', 'Observed source is outside the assigned instruction');
        return { unitId: row.unitId, kg: exactKg(row.kg) };
      });
      if (
        !inputs.length ||
        inputs.reduce((sum, row) => sum + kg(row.kg), 0n) > kg(instruction.maxInputKg)
      )
        reject('GUARD_INVARIANT', 'Actual input exceeds the approved workstation limit');
      const observed = object(payload.output);
      exact(observed, ['kg', 'pieces']);
      actualPieces = observed.pieces === undefined ? undefined : pieceCount(observed.pieces);
      if (instruction.output.pieces !== undefined && actualPieces !== instruction.output.pieces)
        reject(
          'GUARD_INVARIANT',
          'Observed piece count differs from the instruction; report the deviation as blocked work',
        );
      const outputId = randomUUID();
      const locations = new Set(
        inputs.map((source) => materialById.get(source.unitId)!.locationId),
      );
      const locationId =
        instruction.output.locationId ?? (locations.size === 1 ? [...locations][0] : undefined);
      if (!locationId) reject('GUARD_STATE', 'Output location requires Production Planning');
      const leftovers = (input: JsonValue | undefined, reusable: boolean) =>
        list(input ?? [], 16).map((value) => {
          const row = object(value);
          exact(row, ['sourceUnitId', 'kg']);
          id(row.sourceUnitId);
          const source = materialById.get(row.sourceUnitId);
          if (!source || !inputs.some((input) => input.unitId === source.unitId))
            reject(
              'GUARD_ACTOR',
              'Observed remainder or scrap lacks an authorized consumed source',
            );
          const result = { sourceUnitId: source.unitId, kg: exactKg(row.kg) };
          return reusable
            ? { ...result, unitId: randomUUID(), kind: source.kind, locationId: source.locationId }
            : result;
        });
      if (!classified) {
        const remainder = leftovers(payload.remainder, false);
        const measured = [...inputs, { kg: exactKg(observed.kg) }, ...remainder];
        if (measured.some((row) => kg(row.kg) % scale !== 0n))
          reject('GUARD_INVARIANT', 'Measured weight must use whole kilograms');
        if (
          inputs.reduce((n, row) => n + kg(row.kg), 0n) !==
          kg(observed.kg) + remainder.reduce((n, row) => n + kg(row.kg), 0n)
        )
          reject(
            'GUARD_INVARIANT',
            'Production mass balance must equal exactly without unexplained loss',
          );
        for (const source of inputs) {
          if (
            remainder
              .filter((row) => row.sourceUnitId === source.unitId)
              .reduce((n, row) => n + kg(row.kg), 0n) > kg(source.kg)
          )
            reject('GUARD_INVARIANT', 'Remainder exceeds its consumed source');
        }
        if (new Set(inputs.map((row) => row.unitId)).size !== inputs.length)
          reject('GUARD_INVARIANT', 'Duplicate consumed Unit');
        const existingFacts = await this.store.facts(ctx, order.id);
        const allocations = await this.store.allocations(ctx, order.id);
        for (const source of inputs) {
          const material = materialById.get(source.unitId)!;
          const previous = existingFacts
            .filter((fact) => fact.kind === 'CONSUMPTION' && fact.data.unitId === source.unitId)
            .reduce((n, fact) => n + kg(fact.data.kg), 0n);
          const issued = allocations.filter(
            (allocation) => allocation.unitId === source.unitId && allocation.state === 'ISSUED',
          );
          const wip = existingFacts.find(
            (fact) =>
              fact.kind === 'OUTPUT' &&
              fact.data.unitId === source.unitId &&
              fact.data.disposition === 'WIP',
          );
          const limit = issued.length
            ? issued.reduce((n, allocation) => n + kg(allocation.kg), 0n)
            : wip
              ? kg(wip.data.kg)
              : 0n;
          if (previous + kg(source.kg) > limit || kg(source.kg) > kg(material.kg))
            reject(
              'GUARD_INVARIANT',
              'Consumption exceeds its own issued allocation or remaining material',
            );
        }
        validateLineageCapacity(
          inputs,
          [{ kg: exactKg(observed.kg), sourceUnitIds: inputs.map((row) => row.unitId) }],
          remainder,
        );
        if (remainder.length === 0)
          return this.confirmStation(ctx, order, op, operations, instruction, materials, true);
        const started = await this.startStation(ctx, order, op);
        if (!this.store.saveStationEvent) throw new TechnicalError('incompatible');
        await this.store.saveStationEvent(ctx, op, instruction.revision, 'RESULT_REPORTED', {
          actuals: {
            revision: instruction.revision,
            inputs,
            output: {
              kg: exactKg(observed.kg),
              ...(actualPieces !== undefined ? { pieces: actualPieces } : {}),
            },
            remainder,
          },
        });
        return this.result(ctx, started, 'StationMaterialReported', op.state);
      }
      facts = {
        inputs,
        outputs: [
          {
            unitId: outputId,
            kg: exactKg(observed.kg),
            kind: instruction.output.kind,
            locationId,
            sourceUnitIds: inputs.map((source) => source.unitId),
          },
        ],
        residuals: leftovers(payload.remainder, true),
        scraps: leftovers(payload.scrap, false),
        finalizeUnitIds: [],
      };
      handoffUnitIds = [outputId];
    }
    const started = await this.startStation(ctx, order, op);
    const internal: ProductionContext = {
      ...ctx,
      request: { ...ctx.request, command: 'CompleteProductionOperation', payload: facts },
    };
    // The posting command is reachable only through this validated instruction
    // path; retain its exact owner admission and Inventory invariants.
    const result = await this.complete(internal, order, started);
    if (reportEventId) await this.authorize(ctx, 'ACT-PLAN');
    else await this.authorizeStation(ctx, op);
    if (!this.store.saveStationEvent) throw new TechnicalError('incompatible');
    await this.store.saveStationEvent(ctx, op, instruction.revision, 'RESULT', {
      handoffUnitIds: final ? [] : handoffUnitIds,
      ...(reportEventId ? { reportEventId } : {}),
      ...(instruction.mode === 'TRANSFORM' ? { actuals: ctx.request.payload } : {}),
      ...(actualPieces !== undefined ? { actualPieces } : {}),
    });
    return result;
  }
  private async complete(
    ctx: ProductionContext,
    order: ProductionOrder,
    op: ProductionOperation,
  ): Promise<CommandDecision> {
    const input = ctx.request.payload;
    exact(input, ['inputs', 'outputs', 'residuals', 'scraps', 'finalizeUnitIds']);
    const consumed = list(input.inputs).map((raw) => {
      const v = object(raw);
      exact(v, ['unitId', 'kg']);
      id(v.unitId);
      kg(v.kg);
      return { unitId: v.unitId, kg: exactKg(v.kg) };
    });
    const inputIds = consumed.map((v) => v.unitId);
    if (new Set(inputIds).size !== inputIds.length)
      reject('GUARD_INVARIANT', 'Duplicate consumed Unit');
    const outputs = list(input.outputs).map((raw) => {
      const v = object(raw);
      exact(v, ['unitId', 'kg', 'kind', 'locationId', 'sourceUnitIds']);
      id(v.unitId);
      id(v.locationId);
      kg(v.kg);
      text(v.kind);
      const parents = ids(v.sourceUnitIds);
      if (!parents.length || parents.some((parent) => !inputIds.includes(parent)))
        reject('GUARD_INVARIANT', 'Output lineage must reference actual consumed Units');
      return {
        unitId: v.unitId,
        kg: exactKg(v.kg),
        kind: v.kind,
        locationId: v.locationId,
        sourceUnitIds: parents,
      };
    });
    const residuals = list(input.residuals).map((raw) => {
      const v = object(raw);
      exact(v, ['unitId', 'kg', 'kind', 'locationId', 'sourceUnitId']);
      id(v.unitId);
      id(v.locationId);
      id(v.sourceUnitId);
      kg(v.kg);
      text(v.kind);
      if (!inputIds.includes(v.sourceUnitId))
        reject('GUARD_INVARIANT', 'Residual source must be consumed');
      return {
        unitId: v.unitId,
        kg: exactKg(v.kg),
        kind: v.kind,
        locationId: v.locationId,
        sourceUnitId: v.sourceUnitId,
      };
    });
    const scraps = list(input.scraps).map((raw) => {
      const v = object(raw);
      exact(v, ['kg', 'sourceUnitId']);
      id(v.sourceUnitId);
      kg(v.kg);
      if (!inputIds.includes(v.sourceUnitId))
        reject('GUARD_INVARIANT', 'Scrap source must be consumed');
      return { kg: exactKg(v.kg), sourceUnitId: v.sourceUnitId };
    });
    const finalized = ids(input.finalizeUnitIds);
    const final = routeLeaf(order, op.id);
    if (!final && finalized.length)
      reject('GUARD_STATE', 'WIP may finalize only at last required operation');
    const all = [
      ...inputIds,
      ...outputs.map((v) => v.unitId),
      ...residuals.map((v) => v.unitId),
      ...finalized,
    ];
    if (new Set(all).size !== all.length)
      reject('GUARD_INVARIANT', 'Production Units must be disjoint');
    if (outputs.length + residuals.length > 32) reject('GUARD_INVARIANT', 'Too many derived Units');
    if (
      [...consumed, ...outputs, ...residuals, ...scraps].some(
        (entry) => kg(entry.kg) % scale !== 0n,
      )
    )
      reject('GUARD_INVARIANT', 'Measured weight must use whole kilograms');
    const total = consumed.reduce((n, v) => n + kg(v.kg), 0n),
      result = [...outputs, ...residuals, ...scraps].reduce((n, v) => n + kg(v.kg), 0n);
    if (total !== result)
      reject(
        'GUARD_INVARIANT',
        'Production mass balance must equal exactly without unexplained loss',
      );
    for (const source of consumed) {
      const leftover = [...residuals, ...scraps]
        .filter((v) => v.sourceUnitId === source.unitId)
        .reduce((n, v) => n + kg(v.kg), 0n);
      if (leftover > kg(source.kg))
        reject('GUARD_INVARIANT', 'Leftover exceeds its consumed source');
    }
    for (const source of consumed) {
      if (
        !outputs.some((out) => out.sourceUnitIds.includes(source.unitId)) &&
        !residuals.some((out) => out.sourceUnitId === source.unitId) &&
        !scraps.some((out) => out.sourceUnitId === source.unitId)
      )
        reject('GUARD_INVARIANT', 'Every consumed Unit requires actual result lineage');
      const exclusive = outputs
        .filter((out) => out.sourceUnitIds.length === 1 && out.sourceUnitIds[0] === source.unitId)
        .reduce((n, out) => n + kg(out.kg), 0n);
      const leftover = [...residuals, ...scraps]
        .filter((out) => out.sourceUnitId === source.unitId)
        .reduce((n, out) => n + kg(out.kg), 0n);
      if (exclusive + leftover > kg(source.kg))
        reject('GUARD_INVARIANT', 'Source-specific results exceed consumed kg');
    }
    for (const output of outputs)
      if (
        kg(output.kg) >
        consumed
          .filter((source) => output.sourceUnitIds.includes(source.unitId))
          .reduce((n, source) => n + kg(source.kg), 0n)
      )
        reject('GUARD_INVARIANT', 'Output exceeds its actual source kg');
    validateLineageCapacity(consumed, outputs, [...residuals, ...scraps]);
    const facts = await this.store.facts(ctx, order.id),
      allocations = await this.store.allocations(ctx, order.id);
    for (const source of consumed) {
      const previous = facts
        .filter((f) => f.kind === 'CONSUMPTION' && f.data.unitId === source.unitId)
        .reduce((n, f) => n + kg(f.data.kg), 0n);
      const planned = allocations.filter((a) => a.unitId === source.unitId && a.state === 'ISSUED');
      const wip = facts.find(
        (f) =>
          f.kind === 'OUTPUT' && f.data.unitId === source.unitId && f.data.disposition === 'WIP',
      );
      const limit = planned.length
        ? planned.reduce((n, a) => n + kg(a.kg), 0n)
        : wip
          ? kg(wip.data.kg)
          : 0n;
      if (previous + kg(source.kg) > limit)
        reject('GUARD_INVARIANT', 'Consumption exceeds its own issued allocation');
    }
    for (const unitId of finalized) {
      const origin = facts.find(
        (f) => f.kind === 'OUTPUT' && f.data.unitId === unitId && f.data.disposition === 'WIP',
      );
      if (
        !origin ||
        facts.some(
          (f) => (f.kind === 'CONSUMPTION' || f.kind === 'FINALIZED') && f.data.unitId === unitId,
        )
      )
        reject('GUARD_CONFLICT', 'Finalization requires intact existing own WIP');
    }
    const batchInputs = [];
    for (const source of consumed) {
      const factId = await this.writeFact(ctx, order, op, 'CONSUMPTION', source);
      batchInputs.push({ ...source, factId });
    }
    const productBatchId = randomUUID();
    if (outputs.length || residuals.length)
      await this.store.batch(ctx, productBatchId, order.id, op.id);
    const batchOutputs: ProductionOutput[] = [];
    for (const output of outputs) {
      const disposition = final ? 'FINAL' : 'WIP';
      const factId = await this.writeFact(ctx, order, op, 'OUTPUT', {
        ...output,
        disposition,
        productBatchId,
      });
      batchOutputs.push({
        unitId: output.unitId,
        kg: output.kg,
        kind: output.kind,
        locationId: output.locationId,
        factId,
        lotId: productBatchId,
        disposition,
      });
    }
    for (const residual of residuals) {
      const factId = await this.writeFact(ctx, order, op, 'RESIDUAL', {
        ...residual,
        disposition: 'RESIDUAL',
        productBatchId,
      });
      batchOutputs.push({
        unitId: residual.unitId,
        kg: residual.kg,
        kind: residual.kind,
        locationId: residual.locationId,
        factId,
        lotId: productBatchId,
        disposition: 'RESIDUAL',
      });
    }
    for (const scrap of scraps) {
      const [source] = await this.inventory.inspect(ctx, order.id, [scrap.sourceUnitId]);
      if (!source) reject('GUARD_INVARIANT', 'Scrap source unavailable');
      const unitId = randomUUID();
      const factId = await this.writeFact(ctx, order, op, 'SCRAP', {
        ...scrap,
        unitId,
        disposition: 'SCRAP',
        productBatchId,
      });
      batchOutputs.push({
        unitId,
        kg: scrap.kg,
        kind: source.kind,
        locationId: source.locationId,
        factId,
        lotId: productBatchId,
        disposition: 'SCRAP',
      });
    }
    for (const unitId of finalized) await this.writeFact(ctx, order, op, 'FINALIZED', { unitId });
    const batch: ProductionBatch = frozen({
      productionOrderId: order.id,
      operationId: op.id,
      inputs: batchInputs,
      outputs: batchOutputs,
      finalizeUnitIds: finalized,
    });
    if (all.length) {
      this.admissions.set(ctx.transaction, {
        actor: ctx.actor,
        request: canonicalJson(ctx.request as unknown as JsonObject).toString('utf8'),
        orderId: order.id,
        batch,
      });
      try {
        await this.inventory.complete(ctx, batch);
      } finally {
        this.admissions.delete(ctx.transaction);
      }
    }
    await this.authorize(ctx, ctx.actor.actorRole === 'ACT-PLAN' ? 'ACT-PLAN' : 'ACT-OP');
    const updated = { ...op, state: 'COMPLETED' as const };
    await this.store.saveOperation(ctx, updated);
    return this.result(ctx, updated, 'ProductionOperationCompleted', op.state);
  }
  async accessible(ctx: ProductionContext, orderId: string): Promise<boolean> {
    try {
      await this.authorize(ctx);
      const value = await this.store.order(ctx, orderId);
      return value?.customerId === ctx.actor.customerScope;
    } catch (error) {
      if (error instanceof BusinessRejection) return false;
      throw error;
    }
  }
  admittedRelease(
    ctx: ProductionContext,
    salesOrderId: string,
    productionOrderId: string,
    itemId: string,
  ): Promise<boolean> {
    const admission = this.releases.get(ctx.transaction);
    return Promise.resolve(
      !!admission &&
        admission.actor === ctx.actor &&
        admission.salesOrderId === salesOrderId &&
        admission.productionOrderId === productionOrderId &&
        admission.itemId === itemId &&
        admission.request === canonicalJson(ctx.request as unknown as JsonObject).toString('utf8'),
    );
  }
  admittedIssue(ctx: ProductionContext, orderId: string, ids: readonly string[]): Promise<boolean> {
    const a = this.admissions.get(ctx.transaction);
    return Promise.resolve(
      !!a &&
        !!a.unitIds &&
        a.actor === ctx.actor &&
        a.orderId === orderId &&
        a.request === canonicalJson(ctx.request as unknown as JsonObject).toString('utf8') &&
        canonicalJson(a.unitIds as unknown as JsonObject).equals(
          canonicalJson(ids as unknown as JsonObject),
        ),
    );
  }
  admittedCompletion(ctx: ProductionContext, batch: ProductionBatch): Promise<boolean> {
    const a = this.admissions.get(ctx.transaction);
    return Promise.resolve(
      !!a &&
        !!a.batch &&
        a.actor === ctx.actor &&
        a.request === canonicalJson(ctx.request as unknown as JsonObject).toString('utf8') &&
        canonicalJson(a.batch as unknown as JsonObject).equals(
          canonicalJson(batch as unknown as JsonObject),
        ),
    );
  }
  async query(
    supplied: ProductionContext,
    kind: 'GetProductionOrder' | 'GetOperation' | 'GetAllocation',
    idValue: string,
  ): Promise<JsonObject | undefined> {
    const ctx = snapshot(supplied);
    id(idValue);
    await this.authorize(ctx);
    if (this.policy.canOperateStation && ctx.actor.actorRole === 'ACT-OP')
      reject('GUARD_ACTOR', 'Use the station-scoped execution read interface');
    if (kind === 'GetProductionOrder') {
      const value = await this.store.order(ctx, idValue);
      return value && value.customerId === ctx.actor.customerScope
        ? publicRecord(value, ctx.actor.actorRole === 'ACT-PLAN')
        : undefined;
    }
    if (kind !== 'GetOperation' && kind !== 'GetAllocation')
      reject('GUARD_INVARIANT', 'Unknown Production query');
    const value =
      kind === 'GetOperation'
        ? await this.store.operation(ctx, idValue)
        : await this.store.allocation(ctx, idValue);
    if (!value) return undefined;
    const order = await this.store.order(ctx, value.productionOrderId);
    return order?.customerId === ctx.actor.customerScope ? publicRecord(value) : undefined;
  }
}
