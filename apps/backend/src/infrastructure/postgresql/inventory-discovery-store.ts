import {
  readAdministrationPage,
  type AdministrationProjectionReader,
} from './administration-read-store.js';
import type {
  InventoryCandidate,
  InventoryDiscoveryStore,
  InventoryReadContext,
  InventoryReadLedger,
  InventoryReadLinks,
  InventorySelection,
  InventorySalesStockSelection,
  InventorySalesMaterialFilters,
} from '../../modules/inventory/index.js';
import { transactionClient } from './transaction.js';
import { INVENTORY_READ_STATES } from '../../modules/inventory/index.js';

/** Inventory-owned SELECT projection. The caller supplies one authorized read-only snapshot. */
export class PostgresInventoryDiscoveryStore implements InventoryDiscoveryStore {
  async reservationCandidates(
    context: InventoryReadContext,
    unitIds: readonly string[],
  ): Promise<readonly InventoryCandidate[]> {
    return this.selectCandidates(
      context,
      { filters: {}, states: ['AVAILABLE'], take: 16 },
      context.actor.customerScope,
      unitIds,
    );
  }
  async candidates(
    context: InventoryReadContext,
    selection: InventorySelection,
  ): Promise<readonly InventoryCandidate[]> {
    return this.selectCandidates(context, selection);
  }
  async salesCandidates(
    context: InventoryReadContext,
    selection: InventorySalesStockSelection,
  ): Promise<readonly InventoryCandidate[]> {
    return this.selectCandidates(
      context,
      {
        filters: {
          kind: selection.kind,
          ...(selection.unitId === undefined ? {} : { unitId: selection.unitId }),
        },
        states: ['AVAILABLE'],
        ...(selection.afterId === undefined ? {} : { afterUnitId: selection.afterId }),
        take: selection.take,
      },
      context.actor.customerScope,
    );
  }
  async materialCandidates(
    context: InventoryReadContext,
    selection: InventorySalesStockSelection & InventorySalesMaterialFilters,
  ) {
    const { kind, unitId, afterId, take, internalCode, ...specifications } = selection;
    return this.selectCandidates(
      context,
      {
        filters: { kind, ...(unitId ? { unitId } : {}), ...(internalCode ? { internalCode } : {}) },
        states: ['AVAILABLE'],
        ...(afterId ? { afterUnitId: afterId } : {}),
        take,
      },
      context.actor.customerScope,
      undefined,
      specifications,
    );
  }
  async makeCandidates(context: InventoryReadContext, unitIds: readonly string[]) {
    return this.selectCandidates(
      context,
      { filters: {}, states: ['AVAILABLE'], take: 16 },
      context.actor.customerScope,
      unitIds,
      {},
    );
  }
  async makeSourceDetails(context: InventoryReadContext, unitIds: readonly string[]) {
    return this.selectCandidates(
      context,
      { filters: {}, states: INVENTORY_READ_STATES, take: 16 },
      context.actor.customerScope,
      unitIds,
      {},
    );
  }
  private async selectCandidates(
    context: InventoryReadContext,
    selection: InventorySelection,
    customerScope?: string,
    selectedUnitIds?: readonly string[],
    specifications?: Omit<InventorySalesMaterialFilters, 'internalCode'>,
  ): Promise<readonly InventoryCandidate[]> {
    const values: unknown[] = [
      context.actor.installationId,
      context.actor.authorityScopeId,
      selection.states,
    ];
    // Scope and admitted state set constrain every source before filters/keyset/limit.
    const where = [
      'u.installation_id=$1',
      'u.authority_scope=$2',
      'u.state=ANY($3::text[])',
      '(l.unit_id IS NOT NULL OR i.unit_id IS NOT NULL OR p.unit_id IS NOT NULL OR c.unit_id IS NOT NULL)',
    ];
    const parameter = (value: unknown) => {
      values.push(value);
      return '$' + values.length;
    };
    if (customerScope !== undefined)
      where.push(`(u.customer_scope='' OR u.customer_scope=${parameter(customerScope)})`);
    if (selectedUnitIds !== undefined)
      where.push('u.unit_id=ANY(' + parameter(selectedUnitIds) + '::uuid[])');
    const f = selection.filters;
    if (f.unitId !== undefined) where.push('u.unit_id=' + parameter(f.unitId) + '::uuid');
    if (f.lotId !== undefined) where.push('u.lot_id=' + parameter(f.lotId) + '::uuid');
    if (f.kind !== undefined) where.push('u.kind=' + parameter(f.kind));
    if (f.locationId !== undefined)
      where.push('u.location_id=' + parameter(f.locationId) + '::uuid');
    if (f.state !== undefined) where.push('u.state=' + parameter(f.state));
    if (f.origin !== undefined)
      where.push(
        (f.origin === 'LEGACY_RECEIPT'
          ? 'l'
          : f.origin === 'I2_RECEIVING'
            ? 'i'
            : f.origin === 'INTERNAL_CONVERSION'
              ? 'c'
              : 'p') + '.unit_id IS NOT NULL',
      );
    if (f.materialId !== undefined) {
      const value = parameter(f.materialId);
      where.push(
        `u.unit_id IN (SELECT unit_id FROM inventory.material_lot WHERE installation_id=$1 AND authority_scope=$2 AND material_id=${value}::uuid UNION ALL SELECT unit_id FROM inventory.inbound_unit_origin WHERE installation_id=$1 AND authority_scope=$2 AND material_id=${value}::uuid)`,
      );
    }
    if (f.internalCode !== undefined) {
      const value = parameter(f.internalCode);
      where.push(
        `u.unit_id IN (SELECT unit_id FROM inventory.material_lot WHERE installation_id=$1 AND authority_scope=$2 AND internal_code COLLATE "C"=${value} COLLATE "C" UNION ALL SELECT unit_id FROM inventory.inbound_unit_origin WHERE installation_id=$1 AND authority_scope=$2 AND internal_system_code COLLATE "C"=${value} COLLATE "C")`,
      );
    }
    if (specifications) {
      if (specifications.search !== undefined) {
        const value = parameter(specifications.search);
        where.push(`strpos(lower(concat_ws(' ',l.internal_code,i.internal_system_code,l.product_code,
          i.product_number,r.material_name,CASE u.kind WHEN 'COIL' THEN 'کلاف' WHEN 'SHEET' THEN 'ورق'
          WHEN 'ANGLE' THEN 'نبشی' WHEN 'BEAM' THEN 'تیرآهن' ELSE 'سایر' END)),lower(${value}))>0`);
      }
      for (const [dimension, column] of [
        ['widthM', 'width_m'],
        ['thicknessMm', 'thickness_mm'],
        ['lengthM', 'length_m'],
      ] as const) {
        const value = specifications[dimension];
        if (value !== undefined)
          where.push(
            `coalesce(r.${column}::numeric,${dimension === 'thicknessMm' ? "(s.dimensions_mm->>'thickness')::numeric" : dimension === 'widthM' ? "(s.dimensions_mm->>'width')::numeric/1000" : "(s.dimensions_mm->>'length')::numeric/1000"})=${parameter(value)}::numeric`,
          );
      }
      if (specifications.grade !== undefined)
        where.push(`r.grade COLLATE "C"=${parameter(specifications.grade)} COLLATE "C"`);
    }
    if (selection.afterUnitId !== undefined)
      where.push('u.unit_id>' + parameter(selection.afterUnitId) + '::uuid');
    const limit = parameter(selection.take);
    return (
      await transactionClient(context.transaction).query<InventoryCandidate>(
        `
      SELECT u.unit_id AS "unitId",u.lot_id AS "lotId",u.kind,u.location_id AS "locationId",u.customer_scope AS "customerScope",u.state,
      l.unit_id AS "legacyUnitId",l.lot_id AS "legacyLotId",l.material_id AS "legacyMaterialId",l.internal_code AS "legacyInternalCode",l.product_code AS "legacyProductCode",l.receipt_id AS "legacyReceiptId",l.measured_kg::text AS "legacyInitialKg",l.count::text AS "legacyCount",l.type AS "legacyType",l.location_id AS "legacyLocationId",
      i.unit_id AS "i2UnitId",i.lot_id AS "i2LotId",i.material_id AS "i2MaterialId",i.internal_system_code AS "i2InternalCode",i.product_number AS "i2ProductNumber",i.received_unit_id AS "i2ReceivedUnitId",i.arrival_id AS "i2ArrivalId",i.accepted_unit_weight_kg_text AS "i2InitialKg",i.material_type_option_id AS "i2MaterialTypeOptionId",i.classification_profile AS "i2ClassificationProfile",i.weight_basis AS "i2WeightBasis",i.type AS "i2Type",i.location_id AS "i2LocationId",
      p.unit_id AS "productionUnitId",p.product_batch_id AS "productionBatchId",p.customer_id AS "productionCustomerId",p.kg::text AS "productionInitialKg",p.disposition AS "productionDisposition",
      c.unit_id AS "conversionUnitId",c.kg::text AS "conversionInitialKg",CASE WHEN c.kind='SHEET' THEN 'FINAL' ELSE c.kind END AS "conversionDisposition"
      ${specifications ? `,coalesce(r.width_m,((s.dimensions_mm->>'width')::numeric/1000)::text) AS "salesWidthM",coalesce(r.thickness_mm,s.dimensions_mm->>'thickness') AS "salesThicknessMm",coalesce(r.length_m,((s.dimensions_mm->>'length')::numeric/1000)::text) AS "salesLengthM",r.grade AS "salesGrade",r.color AS "salesColor",r.material_name AS "salesMaterialName"` : ''}
      FROM inventory.unit u
      LEFT JOIN inventory.material_lot l ON (l.installation_id,l.authority_scope,l.unit_id)=(u.installation_id,u.authority_scope,u.unit_id)
      LEFT JOIN inventory.inbound_unit_origin i ON (i.installation_id,i.authority_scope,i.unit_id)=(u.installation_id,u.authority_scope,u.unit_id)
      LEFT JOIN inventory.production_origin p ON (p.installation_id,p.authority_scope,p.unit_id)=(u.installation_id,u.authority_scope,u.unit_id)
      LEFT JOIN inventory.conversion_fact c ON (c.installation_id,c.authority_scope,c.unit_id)=(u.installation_id,u.authority_scope,u.unit_id) AND c.kind<>'CONSUMPTION'
      LEFT JOIN inventory.conversion_sheet s ON (s.installation_id,s.authority_scope,s.unit_id)=(u.installation_id,u.authority_scope,u.unit_id)
      ${specifications ? 'LEFT JOIN procurement.sales_source_specs r ON (r.installation_id,r.authority_scope,r.arrival_id,r.received_unit_id)=(i.installation_id,i.authority_scope,i.arrival_id,i.received_unit_id)' : ''}
      WHERE ${where.join(' AND ')} ORDER BY u.unit_id LIMIT ${limit}`,
        values,
      )
    ).rows;
  }
  async ledger(
    context: InventoryReadContext,
    unitIds: readonly string[],
  ): Promise<readonly InventoryReadLedger[]> {
    return (
      await transactionClient(context.transaction).query<InventoryReadLedger>(
        'SELECT unit_id AS "unitId",on_hand_delta::text AS "onHandDelta",reserved_delta::text AS "reservedDelta" FROM inventory.ledger WHERE installation_id=$1 AND authority_scope=$2 AND unit_id=ANY($3::uuid[]) LIMIT 10001',
        [context.actor.installationId, context.actor.authorityScopeId, unitIds],
      )
    ).rows;
  }
  async links(
    context: InventoryReadContext,
    unitIds: readonly string[],
  ): Promise<readonly InventoryReadLinks[]> {
    return (
      await transactionClient(context.transaction).query<InventoryReadLinks>(
        `
      SELECT u.unit_id AS "unitId",b.on_hand::text AS "balanceOnHand",b.reserved::text AS "balanceReserved",r.kg::text AS "claimKg",i.kg::text AS "issueKg",i.customer_id AS "issueCustomerId"
      FROM inventory.unit u
      LEFT JOIN inventory.balance b ON (b.installation_id,b.authority_scope,b.unit_id)=(u.installation_id,u.authority_scope,u.unit_id)
      LEFT JOIN inventory.reservation r ON (r.installation_id,r.authority_scope,r.unit_id)=(u.installation_id,u.authority_scope,u.unit_id) AND r.state='ACTIVE'
      LEFT JOIN inventory.production_issue i ON (i.installation_id,i.authority_scope,i.unit_id)=(u.installation_id,u.authority_scope,u.unit_id) AND i.state='ACTIVE'
      WHERE u.installation_id=$1 AND u.authority_scope=$2 AND u.unit_id=ANY($3::uuid[])`,
        [context.actor.installationId, context.actor.authorityScopeId, unitIds],
      )
    ).rows;
  }
}

// MAN-01-FR-001: published bounded owner read projections, no mutation authority.
export const readAdministrationInventory: AdministrationProjectionReader = (actor, tx, input) =>
  readAdministrationPage(
    actor,
    tx,
    input,
    `SELECT u.unit_id AS id,u.kind,u.state,u.lot_id::text AS "lotId",COALESCE(l.kg,0)::text AS "onHandKg",COALESCE(l.reserved,0)::text AS "reservedKg" FROM inventory.unit u LEFT JOIN LATERAL (SELECT sum(on_hand_delta) AS kg,sum(reserved_delta) AS reserved FROM inventory.ledger WHERE installation_id=u.installation_id AND authority_scope=u.authority_scope AND unit_id=u.unit_id) l ON true WHERE u.installation_id=$1 AND u.authority_scope=$2`,
  );
export const readAdministrationTraceability: AdministrationProjectionReader = (actor, tx, input) =>
  readAdministrationPage(
    actor,
    tx,
    input,
    `SELECT ledger_id AS id,unit_id::text AS "unitId",source_fact_id::text AS "sourceFactId",command_id AS command,on_hand_delta::text AS kg,occurred_at::text AS date FROM inventory.ledger WHERE installation_id=$1 AND authority_scope=$2`,
  );
