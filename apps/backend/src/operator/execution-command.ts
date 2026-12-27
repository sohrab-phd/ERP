import { planningKg } from './production.js';
import { stationReasonNames } from './work-instruction.js';

export type ExecutionRole = 'ACT-OP' | 'ACT-PLAN';
export class ExecutionInputError extends Error {}
export type ExecutionCommand =
  | 'BeginStationInstruction'
  | 'ConfirmStationInstruction'
  | 'ClassifyStationMaterial'
  | 'BlockStationInstruction'
  | 'ResolveStationInstruction'
  | 'StartProductionOrder'
  | 'CompleteOperationPartial'
  | 'CompleteProductionOrder'
  | 'CloseProductionOrder'
  | 'RecordStationEntry'
  | 'DeclareStationCompletion'
  | 'StartProductionOperation'
  | 'CompleteProductionOperation';
const targets: Record<ExecutionCommand, string> = {
  BeginStationInstruction: 'production-operation',
  ConfirmStationInstruction: 'production-operation',
  ClassifyStationMaterial: 'production-operation',
  BlockStationInstruction: 'production-operation',
  ResolveStationInstruction: 'production-operation',
  StartProductionOrder: 'production-order',
  CompleteOperationPartial: 'production-order',
  CompleteProductionOrder: 'production-order',
  CloseProductionOrder: 'production-order',
  RecordStationEntry: 'production-operation',
  DeclareStationCompletion: 'production-operation',
  StartProductionOperation: 'production-operation',
  CompleteProductionOperation: 'production-operation',
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const key = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
function object(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function fields(v: Record<string, unknown>, names: string) {
  return Object.keys(v).sort().join(',') === names;
}
function ids(v: unknown): v is string[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= 32 &&
    v.every((id) => typeof id === 'string' && uuid.test(id)) &&
    new Set(v).size === v.length
  );
}
export function executionRoleAllows(command: ExecutionCommand, role: ExecutionRole): boolean {
  return role === 'ACT-PLAN'
    ? [
        'CompleteProductionOrder',
        'CloseProductionOrder',
        'ResolveStationInstruction',
        'ClassifyStationMaterial',
      ].includes(command)
    : ['BeginStationInstruction', 'ConfirmStationInstruction', 'BlockStationInstruction'].includes(
        command,
      );
}
export function validExecutionBody(serialized: string, role?: ExecutionRole): boolean {
  try {
    if (new TextEncoder().encode(serialized).length > 4096) return false;
    const b: unknown = JSON.parse(serialized);
    if (
      !object(b) ||
      JSON.stringify(b) !== serialized ||
      !fields(b, 'command,contract_version,idempotency_key,payload,preconditions,target') ||
      typeof b.command !== 'string' ||
      !Object.hasOwn(targets, b.command) ||
      b.contract_version !== 1 ||
      typeof b.idempotency_key !== 'string' ||
      !key.test(b.idempotency_key) ||
      !object(b.target) ||
      !fields(b.target, 'id,kind') ||
      b.target.kind !== targets[b.command as ExecutionCommand] ||
      typeof b.target.id !== 'string' ||
      !uuid.test(b.target.id) ||
      !object(b.preconditions) ||
      Object.keys(b.preconditions).length ||
      !object(b.payload) ||
      (role !== undefined && !executionRoleAllows(b.command as ExecutionCommand, role))
    )
      return false;
    if (b.command === 'ClassifyStationMaterial') {
      const p = b.payload;
      if (
        !fields(p, 'expectedResultEventId,residuals,revision,scraps') ||
        !Number.isSafeInteger(p.revision) ||
        (p.revision as number) < 1 ||
        typeof p.expectedResultEventId !== 'string' ||
        !/^[1-9][0-9]{0,18}$/u.test(p.expectedResultEventId)
      )
        return false;
      for (const name of ['residuals', 'scraps']) {
        const rows = p[name];
        if (
          !Array.isArray(rows) ||
          rows.length > 16 ||
          !rows.every(
            (row) =>
              object(row) &&
              fields(row, 'kg,sourceUnitId') &&
              typeof row.sourceUnitId === 'string' &&
              uuid.test(row.sourceUnitId) &&
              typeof row.kg === 'string' &&
              /^[1-9][0-9]{0,19}$/u.test(row.kg),
          )
        )
          return false;
      }
      return true;
    }
    if (
      [
        'BeginStationInstruction',
        'ConfirmStationInstruction',
        'BlockStationInstruction',
        'ResolveStationInstruction',
      ].includes(b.command)
    ) {
      const p = b.payload;
      if (!Number.isSafeInteger(p.revision) || (p.revision as number) < 1) return false;
      const reason = (value: unknown) =>
        typeof value === 'string' &&
        !!value.trim() &&
        [...value].length <= 1000 &&
        !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff]/u.test(value);
      if (b.command === 'BeginStationInstruction') return fields(p, 'revision');
      if (b.command === 'BlockStationInstruction')
        return (
          (fields(p, 'reason,reasonCode,revision') ||
            fields(p, 'observations,reason,reasonCode,revision')) &&
          (p.observations === undefined || reason(p.observations)) &&
          typeof p.reasonCode === 'string' &&
          Object.hasOwn(stationReasonNames, p.reasonCode) &&
          reason(p.reason)
        );
      if (b.command === 'ResolveStationInstruction')
        return (
          (fields(p, 'reason,revision') ||
            (fields(p, 'expectedBlockedEventId,reason,revision') &&
              typeof p.expectedBlockedEventId === 'string' &&
              /^[1-9][0-9]{0,18}$/u.test(p.expectedBlockedEventId))) &&
          reason(p.reason)
        );
      if (fields(p, 'revision')) return true;
      if (
        Object.keys(p).some((k) => !['revision', 'inputs', 'output', 'remainder'].includes(k)) ||
        !Array.isArray(p.inputs) ||
        !p.inputs.length ||
        p.inputs.length > 16 ||
        !object(p.output) ||
        !['kg', 'kg,pieces'].includes(Object.keys(p.output).sort().join(',')) ||
        typeof p.output.kg !== 'string' ||
        !/^[1-9][0-9]{0,19}$/u.test(p.output.kg) ||
        (p.output.pieces !== undefined &&
          (typeof p.output.pieces !== 'string' || !/^[1-9][0-9]{0,19}$/u.test(p.output.pieces)))
      )
        return false;
      const sources = new Set<string>();
      for (const row of p.inputs) {
        if (
          !object(row) ||
          !fields(row, 'kg,unitId') ||
          typeof row.unitId !== 'string' ||
          !uuid.test(row.unitId) ||
          typeof row.kg !== 'string' ||
          !/^[1-9][0-9]{0,19}$/u.test(row.kg) ||
          sources.has(row.unitId)
        )
          return false;
        sources.add(row.unitId);
      }
      for (const name of ['remainder']) {
        if (p[name] === undefined) continue;
        if (
          !Array.isArray(p[name]) ||
          p[name].length > 16 ||
          !p[name].every(
            (row) =>
              object(row) &&
              fields(row, 'kg,sourceUnitId') &&
              typeof row.sourceUnitId === 'string' &&
              sources.has(row.sourceUnitId) &&
              typeof row.kg === 'string' &&
              /^[1-9][0-9]{0,19}$/u.test(row.kg),
          )
        )
          return false;
      }
      return true;
    }
    if (b.command !== 'CompleteProductionOperation') return !Object.keys(b.payload).length;
    const p = b.payload;
    if (
      !fields(p, 'finalizeUnitIds,inputs,outputs,residuals,scraps') ||
      !['inputs', 'outputs', 'residuals', 'scraps', 'finalizeUnitIds'].every(
        (name) => Array.isArray(p[name]) && p[name].length <= 32,
      )
    )
      return false;
    const inputs = p.inputs as unknown[],
      outputs = p.outputs as unknown[],
      residuals = p.residuals as unknown[],
      scraps = p.scraps as unknown[];
    if (outputs.length + residuals.length > 32) return false;
    const positive = (r: Record<string, unknown>) =>
      typeof r.kg === 'string' && planningKg(r.kg) !== undefined;
    if (
      !inputs.every(
        (r) =>
          object(r) &&
          fields(r, 'kg,unitId') &&
          typeof r.unitId === 'string' &&
          uuid.test(r.unitId) &&
          positive(r),
      )
    )
      return false;
    const inputRows = inputs as { unitId: string; kg: string }[],
      inputIds = new Set(inputRows.map((r) => r.unitId));
    if (inputIds.size !== inputRows.length) return false;
    if (
      !outputs.every(
        (r) =>
          object(r) &&
          fields(r, 'kg,kind,locationId,sourceUnitIds,unitId') &&
          typeof r.unitId === 'string' &&
          uuid.test(r.unitId) &&
          typeof r.locationId === 'string' &&
          uuid.test(r.locationId) &&
          typeof r.kind === 'string' &&
          r.kind.trim().length > 0 &&
          !/[\p{Cc}\p{Cs}]/u.test(r.kind) &&
          new TextEncoder().encode(r.kind).length <= 128 &&
          ids(r.sourceUnitIds) &&
          r.sourceUnitIds.every((id) => inputIds.has(id)) &&
          positive(r),
      )
    )
      return false;
    if (
      !residuals.every(
        (r) =>
          object(r) &&
          fields(r, 'kg,kind,locationId,sourceUnitId,unitId') &&
          typeof r.unitId === 'string' &&
          uuid.test(r.unitId) &&
          typeof r.locationId === 'string' &&
          uuid.test(r.locationId) &&
          typeof r.kind === 'string' &&
          r.kind.trim().length > 0 &&
          !/[\p{Cc}\p{Cs}]/u.test(r.kind) &&
          new TextEncoder().encode(r.kind).length <= 128 &&
          typeof r.sourceUnitId === 'string' &&
          inputIds.has(r.sourceUnitId) &&
          positive(r),
      )
    )
      return false;
    if (
      !scraps.every(
        (r) =>
          object(r) &&
          fields(r, 'kg,sourceUnitId') &&
          typeof r.sourceUnitId === 'string' &&
          inputIds.has(r.sourceUnitId) &&
          positive(r),
      )
    )
      return false;
    const derived = [...outputs, ...residuals] as { unitId: string; kg: string }[];
    const finalized = p.finalizeUnitIds as unknown[];
    if (!finalized.every((id) => typeof id === 'string' && uuid.test(id))) return false;
    const allIds = [...inputIds, ...derived.map((r) => r.unitId), ...finalized];
    if (new Set(allIds).size !== allIds.length) return false;
    return (
      inputRows.reduce((sum, r) => sum + planningKg(r.kg)!, 0n) ===
      [...derived, ...(scraps as { kg: string }[])].reduce((sum, r) => sum + planningKg(r.kg)!, 0n)
    );
  } catch {
    return false;
  }
}
export function executionCommandBody(
  command: ExecutionCommand,
  targetId: string,
  payload: Record<string, unknown> = {},
): string {
  if (
    command === 'ResolveStationInstruction' &&
    (typeof payload.expectedBlockedEventId !== 'string' ||
      !/^[1-9][0-9]{0,18}$/u.test(payload.expectedBlockedEventId))
  )
    throw new ExecutionInputError('گزارش مشکل را تازه‌سازی کنید و دوباره بررسی کنید.');
  const body = JSON.stringify({
    command,
    contract_version: 1,
    idempotency_key: crypto.randomUUID(),
    target: { kind: targets[command], id: targetId },
    payload,
    preconditions: {},
  });
  if (new TextEncoder().encode(body).length > 4096)
    throw new ExecutionInputError(
      'اندازهٔ درخواست از حد مجاز بیشتر است؛ متن شرح یا مشاهدات را کوتاه کنید. اطلاعات شما حفظ شده است.',
    );
  if (!validExecutionBody(body))
    throw new ExecutionInputError(
      'اطلاعات عملیات معتبر نیست؛ شناسه‌ها، وزن‌ها و تراز مصرف و خروجی را بررسی کنید.',
    );
  return body;
}
export interface ExecutionDependencies {
  root: HTMLElement;
  api<T>(
    path: string,
    body: object,
    customerId: string | undefined,
    signal: AbortSignal,
  ): Promise<T>;
  role(): ExecutionRole;
  stations?(): readonly string[];
  canUse(): boolean;
  writeBlocked(): boolean;
  customerChanged(customerId?: string): boolean | void;
  command(body: string, customerId: string): Promise<'accepted' | 'rejected' | 'uncertain'>;
  error(error: unknown): string;
}
