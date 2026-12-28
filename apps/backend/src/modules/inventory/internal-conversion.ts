import { randomUUID } from 'node:crypto';
import {
  BusinessRejection,
  type CommandContract,
  type GuardRejection,
  type JsonObject,
  canonicalJson,
  validUuid,
} from '@navard/shared-kernel';
import type { InventoryStore, PostingContext, PostingEffect } from './contracts.js';
import type { InventoryPostingService } from './posting-service.js';
export interface ConversionInstruction {
  id: string;
  coilId: string;
  stationId: string;
  inputKg: string;
  locationId: string;
  state: string;
  revision: number;
  report?: { sheets: SheetMeasurement[]; remainderKg: string };
}
export interface SheetMeasurement {
  kg: string;
  dimensionsMm: { length: string; width: string; thickness: string };
  cuttingDate: string;
}
export interface ConversionStore {
  lock(c: PostingContext): Promise<void>;
  open(c: PostingContext, orderId: string): Promise<boolean>;
  opened(c: PostingContext, coilId: string): Promise<boolean>;
  eligible(c: PostingContext, stationId: string, operator: boolean): Promise<boolean>;
  insert(c: PostingContext, instruction: ConversionInstruction): Promise<void>;
  instruction(c: PostingContext, id: string): Promise<ConversionInstruction | undefined>;
  report(
    c: PostingContext,
    id: string,
    report: { sheets: SheetMeasurement[]; remainderKg: string },
  ): Promise<void>;
  finish(c: PostingContext, i: ConversionInstruction): Promise<void>;
  complete(
    c: PostingContext,
    instruction: ConversionInstruction,
    effects: readonly PostingEffect[],
    sheets: SheetMeasurement[],
  ): Promise<void>;
  query(c: PostingContext): Promise<JsonObject>;
}
const fail = (message: string): never => {
  throw new BusinessRejection({ family: 'GUARD_INVARIANT', message });
};
function whole(value: unknown, zero = false): string {
  if (
    typeof value !== 'string' ||
    !/^(0|[1-9][0-9]{0,15})$/.test(value) ||
    (!zero && value === '0')
  )
    fail('Actual whole kilograms required');
  return value as string;
}
function exact(o: object, keys: string[]) {
  if (Object.keys(o).some((k) => !keys.includes(k))) fail('Unexpected conversion field');
}
function sheets(value: unknown): SheetMeasurement[] {
  if (!Array.isArray(value) || !value.length || value.length > 30)
    fail('Report 1 to 30 individual sheets');
  return (value as SheetMeasurement[]).map((s) => {
    if (!s || typeof s !== 'object') fail('Individual measured sheet required');
    exact(s, ['kg', 'dimensionsMm', 'cuttingDate']);
    whole(s.kg);
    if (!s.dimensionsMm || typeof s.dimensionsMm !== 'object') fail('Sheet dimensions required');
    exact(s.dimensionsMm, ['length', 'width', 'thickness']);
    for (const key of ['length', 'width', 'thickness'] as const)
      if (
        typeof s.dimensionsMm[key] !== 'string' ||
        !/^(?:[1-9][0-9]{0,8}|0)(?:\.[0-9]{1,6})?$/.test(s.dimensionsMm[key]) ||
        Number(s.dimensionsMm[key]) <= 0
      )
        fail('Positive exact millimetres required');
    if (
      typeof s.cuttingDate !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(s.cuttingDate) ||
      !Number.isFinite(Date.parse(s.cuttingDate)) ||
      new Date(s.cuttingDate).toISOString().slice(0, 10) !== s.cuttingDate
    )
      fail('Valid cutting date required');
    return s;
  });
}
export class InternalConversionService {
  private admissions = new WeakMap<object, readonly PostingEffect[]>();
  constructor(
    private store: ConversionStore,
    private units: InventoryStore,
    private posting: InventoryPostingService,
    private current: (c: PostingContext) => Promise<boolean>,
  ) {}
  async allowed(c: PostingContext) {
    return c.actor.temporary !== true && (await this.current(c));
  }
  // IPS snapshots effects, so validate the exact immutable quantity/source binding.
  validates(c: PostingContext, e: PostingEffect): Promise<GuardRejection | undefined> {
    const entries = this.admissions.get(c.transaction);
    return Promise.resolve(
      entries?.some((v) =>
        canonicalJson(v as unknown as JsonObject).equals(canonicalJson(e as unknown as JsonObject)),
      )
        ? undefined
        : { family: 'GUARD_ACTOR', message: 'Conversion posting not admitted' },
    );
  }
  contracts(): CommandContract[] {
    const scalar = { type: 'scalar' as const };
    return [
      'ConfirmCoilOpening',
      'IssueCoilConversion',
      'ReportCoilConversion',
      'ClassifyCoilConversion',
    ].map((command) => ({
      command,
      version: 1,
      active: true,
      payloadShape:
        command === 'ConfirmCoilOpening'
          ? { productionOrderId: scalar }
          : command === 'IssueCoilConversion'
            ? { coilId: scalar, stationId: scalar, inputKg: scalar, locationId: scalar }
            : command === 'ReportCoilConversion'
              ? {
                  revision: scalar,
                  sheets: {
                    type: 'array' as const,
                    element: {
                      type: 'object' as const,
                      fields: {
                        kg: scalar,
                        dimensionsMm: {
                          type: 'object' as const,
                          fields: { length: scalar, width: scalar, thickness: scalar },
                        },
                        cuttingDate: scalar,
                      },
                    },
                  },
                  remainderKg: scalar,
                }
              : { revision: scalar, residualKg: scalar, scrapKg: scalar },
      preconditionsShape: {},
      execute: (request, actor, transaction) => this.execute({ request, actor, transaction }),
    }));
  }
  async execute(c: PostingContext) {
    const p = c.request.payload,
      name = c.request.command;
    const opening = name === 'ConfirmCoilOpening';
    if (
      !(await this.allowed(c)) ||
      c.request.target.kind !== 'inventory-conversion' ||
      c.actor.actorRole !== (name === 'ReportCoilConversion' ? 'ACT-OP' : 'ACT-PLAN') ||
      (!opening && c.actor.customerScope !== undefined)
    )
      throw new BusinessRejection({
        family: 'GUARD_ACTOR',
        message: 'Conversion authority unavailable',
      });
    await this.store.lock(c);
    if (!(await this.allowed(c)))
      throw new BusinessRejection({
        family: 'GUARD_ACTOR',
        message: 'Current conversion authority required',
      });
    if (opening) {
      exact(p, ['productionOrderId']);
      if (!validUuid(p.productionOrderId) || !(await this.store.open(c, p.productionOrderId)))
        fail('Opening requires an issued coil and its customer production order');
    } else if (name === 'IssueCoilConversion') {
      exact(p, ['coilId', 'stationId', 'inputKg', 'locationId']);
      if (
        !validUuid(p.coilId) ||
        typeof p.stationId !== 'string' ||
        !/^[-A-Za-z0-9_]{1,128}$/.test(p.stationId) ||
        !validUuid(p.locationId)
      )
        fail('Conversion identity required');
      whole(p.inputKg);
      await this.units.lock(c, [p.coilId as string], []);
      const unit = await this.units.unit(c, p.coilId as string),
        balance = await this.units.balance(c, p.coilId as string);
      if (
        !unit ||
        unit.kind !== 'COIL' ||
        unit.customerScope !== '' ||
        !['ISSUED_TO_PRODUCTION', 'PARTIALLY_CONSUMED'].includes(unit.state) ||
        !balance ||
        balance.reserved !== '0' ||
        BigInt(whole(balance.onHand, true)) < BigInt(p.inputKg as string) ||
        !(await this.store.opened(c, p.coilId as string)) ||
        !(await this.store.eligible(c, p.stationId as string, false))
      )
        fail('Opened material or station unavailable');
      await this.store.insert(c, {
        id: c.request.target.id,
        coilId: p.coilId as string,
        stationId: p.stationId as string,
        inputKg: p.inputKg as string,
        locationId: p.locationId as string,
        state: 'ISSUED',
        revision: 1,
      });
    } else {
      const instruction = await this.store.instruction(c, c.request.target.id);
      if (!instruction || p.revision !== instruction.revision)
        throw new BusinessRejection({
          family: 'GUARD_CONFLICT',
          message: 'Stale conversion instruction',
        });
      if (name === 'ReportCoilConversion') {
        exact(p, ['revision', 'sheets', 'remainderKg']);
        if (
          instruction.state !== 'ISSUED' ||
          !(await this.store.eligible(c, instruction.stationId, true))
        )
          throw new BusinessRejection({
            family: 'GUARD_ACTOR',
            message: 'Assigned station instruction required',
          });
        const rows = sheets(p.sheets);
        whole(p.remainderKg, true);
        if (
          rows.reduce((n, s) => n + BigInt(s.kg), 0n) + BigInt(p.remainderKg as string) !==
          BigInt(instruction.inputKg)
        )
          fail('Measured result must reconcile exactly');
        await this.store.report(c, instruction.id, {
          sheets: rows,
          remainderKg: p.remainderKg as string,
        });
      } else {
        exact(p, ['revision', 'residualKg', 'scrapKg']);
        if (instruction.state !== 'REPORTED' || !instruction.report)
          fail('Reported conversion required');
        whole(p.residualKg, true);
        whole(p.scrapKg, true);
        if (
          BigInt(p.residualKg as string) + BigInt(p.scrapKg as string) !==
          BigInt(instruction.report!.remainderKg)
        )
          fail('Classification must match reported remainder');
        await this.units.lock(c, [instruction.coilId], []);
        const unit = await this.units.unit(c, instruction.coilId),
          balance = await this.units.balance(c, instruction.coilId);
        if (
          !unit ||
          !balance ||
          !['ISSUED_TO_PRODUCTION', 'PARTIALLY_CONSUMED'].includes(unit.state) ||
          BigInt(whole(balance.onHand, true)) < BigInt(instruction.inputKg)
        )
          fail('Remaining coil unavailable');
        const source = () => ({ factId: randomUUID(), effectId: randomUUID() });
        const effects: PostingEffect[] = [
          {
            type: 'STOCK_OUT',
            source: source(),
            unitId: unit!.id,
            kg: instruction.inputKg,
            nextState:
              BigInt(whole(balance!.onHand, true)) === BigInt(instruction.inputKg)
                ? 'CONSUMED'
                : 'PARTIALLY_CONSUMED',
          },
        ];
        for (const row of instruction.report!.sheets)
          effects.push({
            type: 'STOCK_IN',
            source: source(),
            unitId: randomUUID(),
            kg: row.kg,
            create: {
              lotId: instruction.id,
              kind: 'SHEET',
              locationId: instruction.locationId,
              customerScope: '',
            },
          });
        for (const [kg, kind] of [
          [p.residualKg, 'RESIDUAL'],
          [p.scrapKg, 'SCRAP'],
        ] as const)
          if (kg !== '0')
            effects.push({
              type: 'STOCK_IN',
              source: source(),
              unitId: randomUUID(),
              kg: kg as string,
              create: {
                lotId: instruction.id,
                kind: 'COIL',
                locationId: instruction.locationId,
                customerScope: '',
              },
              ...(kind === 'SCRAP' ? { nextState: 'SCRAPPED' as const } : {}),
            });
        this.admissions.set(c.transaction, effects);
        try {
          await this.store.complete(c, instruction, effects, instruction.report!.sheets);
          await this.posting.post(c, effects);
          await this.store.finish(c, instruction);
        } finally {
          this.admissions.delete(c.transaction);
        }
      }
    }
    return {
      outcome: 'accepted' as const,
      event: name,
      factIdentity: c.request.target.id,
      data: { id: c.request.target.id },
    };
  }
  async query(c: PostingContext) {
    if (
      !(await this.allowed(c)) ||
      c.actor.customerScope !== undefined ||
      !['ACT-PLAN', 'ACT-OP'].includes(c.actor.actorRole)
    )
      throw new BusinessRejection({
        family: 'GUARD_ACTOR',
        message: 'Conversion reads unavailable',
      });
    return this.store.query(c);
  }
}
