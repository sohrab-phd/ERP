import { BusinessRejection, type JsonObject } from '@navard/shared-kernel';
import type {
  ConversionStore,
  ConversionInstruction,
  SheetMeasurement,
} from '../../modules/inventory/index.js';
import type {
  PostingContext,
  PostingEffect,
  InventoryStore,
  InventoryProductionStore,
} from '../../modules/inventory/index.js';
import { transactionClient } from './transaction.js';
const scope = (c: PostingContext) => [c.actor.installationId, c.actor.authorityScopeId];
const columns =
  'instruction_id AS id,coil_id AS "coilId",station_id AS "stationId",input_kg::text AS "inputKg",location_id AS "locationId",state,revision,report';
export class PostgresInternalConversionStore implements ConversionStore {
  constructor(
    private units: InventoryStore,
    private issues: InventoryProductionStore,
    private production: {
      eligible: (c: PostingContext, id: string, operator: boolean) => Promise<boolean>;
      order: (c: PostingContext, id: string) => Promise<boolean>;
      stations: (c: PostingContext) => Promise<{ id: string; label: string }[]>;
      finish: (c: PostingContext, id: string) => Promise<void>;
    },
  ) {}

  async lock(c: PostingContext) {
    await transactionClient(c.transaction).query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1,0))',
      [JSON.stringify(['internal-conversion', ...scope(c)])],
    );
  }
  async open(c: PostingContext, orderId: string) {
    const db = transactionClient(c.transaction);
    if (await this.opened(c, c.request.target.id))
      throw new BusinessRejection({
        family: 'GUARD_CONFLICT',
        message: 'Coil opening already confirmed',
      });
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      JSON.stringify(['production-order', ...scope(c), orderId]),
    ]);
    await this.units.lock(c, [c.request.target.id], []);
    const unit = await this.units.unit(c, c.request.target.id),
      issue = await this.issues.activeIssue(c, c.request.target.id);
    if (
      !unit ||
      unit.kind !== 'COIL' ||
      !['ISSUED_TO_PRODUCTION', 'PARTIALLY_CONSUMED'].includes(unit.state) ||
      issue?.productionOrderId !== orderId ||
      !(await this.production.order(c, orderId))
    )
      return false;
    await db.query(
      'INSERT INTO inventory.opened_coil(installation_id,authority_scope,coil_id,production_order_id,customer_id,issuer,subject) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [
        ...scope(c),
        c.request.target.id,
        orderId,
        c.actor.customerScope,
        c.actor.principal.issuer,
        c.actor.principal.subject,
      ],
    );
    return true;
  }
  async opened(c: PostingContext, id: string) {
    return (
      (
        await transactionClient(c.transaction).query(
          'SELECT coil_id FROM inventory.opened_coil WHERE installation_id=$1 AND authority_scope=$2 AND coil_id=$3',
          [...scope(c), id],
        )
      ).rowCount === 1
    );
  }
  eligible(c: PostingContext, stationId: string, operator: boolean) {
    return this.production.eligible(c, stationId, operator);
  }
  async insert(c: PostingContext, i: ConversionInstruction) {
    const db = transactionClient(c.transaction);
    if (
      (
        await db.query(
          "SELECT instruction_id FROM inventory.conversion_instruction WHERE installation_id=$1 AND authority_scope=$2 AND (coil_id=$3 OR station_id=$4) AND state<>'COMPLETED'",
          [...scope(c), i.coilId, i.stationId],
        )
      ).rowCount
    )
      throw new BusinessRejection({
        family: 'GUARD_CONFLICT',
        message: 'Coil or station already assigned',
      });
    await db.query(
      "INSERT INTO inventory.conversion_instruction(installation_id,authority_scope,instruction_id,coil_id,station_id,input_kg,location_id,state,revision,issuer,subject) VALUES($1,$2,$3,$4,$5,$6,$7,'ISSUED',1,$8,$9)",
      [
        ...scope(c),
        i.id,
        i.coilId,
        i.stationId,
        i.inputKg,
        i.locationId,
        c.actor.principal.issuer,
        c.actor.principal.subject,
      ],
    );
  }
  async instruction(c: PostingContext, id: string) {
    return (
      await transactionClient(c.transaction).query<ConversionInstruction>(
        'SELECT ' +
          columns +
          ' FROM inventory.conversion_instruction WHERE installation_id=$1 AND authority_scope=$2 AND instruction_id=$3 FOR UPDATE',
        [...scope(c), id],
      )
    ).rows[0];
  }
  async report(
    c: PostingContext,
    id: string,
    report: { sheets: SheetMeasurement[]; remainderKg: string },
  ) {
    await transactionClient(c.transaction).query(
      "UPDATE inventory.conversion_instruction SET state='REPORTED',revision=2,report=$4,reported_at=clock_timestamp(),reported_issuer=$5,reported_subject=$6 WHERE installation_id=$1 AND authority_scope=$2 AND instruction_id=$3",
      [
        ...scope(c),
        id,
        JSON.stringify(report),
        c.actor.principal.issuer,
        c.actor.principal.subject,
      ],
    );
  }
  async complete(
    c: PostingContext,
    i: ConversionInstruction,
    effects: readonly PostingEffect[],
    sheets: SheetMeasurement[],
  ) {
    const db = transactionClient(c.transaction);
    const next =
      (
        await db.query<{ next_sequence: number }>(
          'UPDATE inventory.opened_coil SET next_sequence=next_sequence+$4 WHERE installation_id=$1 AND authority_scope=$2 AND coil_id=$3 RETURNING next_sequence',
          [...scope(c), i.coilId, sheets.length],
        )
      ).rows[0]!.next_sequence - sheets.length;
    for (const [index, e] of effects.entries()) {
      const kind =
        index === 0
          ? 'CONSUMPTION'
          : index <= sheets.length
            ? 'SHEET'
            : e.type === 'STOCK_IN' && e.nextState === 'SCRAPPED'
              ? 'SCRAP'
              : 'RESIDUAL';
      await db.query(
        'INSERT INTO inventory.conversion_fact(installation_id,authority_scope,fact_id,instruction_id,coil_id,unit_id,kind,kg,issuer,subject,command_key) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        [
          ...scope(c),
          e.source.factId,
          i.id,
          i.coilId,
          e.unitId,
          kind,
          'kg' in e ? e.kg : '0',
          c.actor.principal.issuer,
          c.actor.principal.subject,
          c.request.idempotency_key,
        ],
      );
      if (kind === 'SHEET') {
        const sheet = sheets[index - 1]!;
        await db.query(
          'INSERT INTO inventory.conversion_sheet(installation_id,authority_scope,unit_id,coil_id,instruction_id,sequence,kg,dimensions_mm,cutting_date) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [
            ...scope(c),
            e.unitId,
            i.coilId,
            i.id,
            next + index - 1,
            sheet.kg,
            JSON.stringify(sheet.dimensionsMm),
            sheet.cuttingDate,
          ],
        );
      }
    }
    await db.query(
      "UPDATE inventory.conversion_instruction SET state='COMPLETED',revision=3 WHERE installation_id=$1 AND authority_scope=$2 AND instruction_id=$3",
      [...scope(c), i.id],
    );
  }
  async finish(c: PostingContext, i: ConversionInstruction) {
    const unit = await this.units.unit(c, i.coilId);
    if (unit?.state === 'CONSUMED') await this.production.finish(c, i.coilId);
  }
  async query(c: PostingContext): Promise<JsonObject> {
    const db = transactionClient(c.transaction);
    const manager = c.actor.actorRole === 'ACT-PLAN';
    const rows = (
      await db.query<ConversionInstruction>(
        'SELECT ' +
          columns +
          ' FROM inventory.conversion_instruction WHERE installation_id=$1 AND authority_scope=$2 ORDER BY (revision=3),created_at DESC LIMIT 50',
        scope(c),
      )
    ).rows;
    const instructions: JsonObject[] = [];
    for (const row of rows)
      if (manager || (await this.production.eligible(c, row.stationId, true)))
        instructions.push(row as unknown as JsonObject);
    const coils: JsonObject[] = [];
    if (manager) {
      const opened = (
        await db.query<{ coil_id: string }>(
          'SELECT coil_id FROM inventory.opened_coil WHERE installation_id=$1 AND authority_scope=$2 ORDER BY opened_at DESC LIMIT 50',
          scope(c),
        )
      ).rows;
      for (const row of opened) {
        const balance = await this.units.balance(c, row.coil_id);
        if (balance && Number(balance.onHand) > 0)
          coils.push({ coilId: row.coil_id, remainingKg: balance.onHand });
      }
    }
    const stations = await this.production.stations(c);
    return { data: { coils, instructions, stations } };
  }
}
