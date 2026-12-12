import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';

void test('Sales source specification view preserves the actual received material name and technical attributes', async () => {
  await withDatabase(async (db) => {
    const installation = randomUUID(),
      option = randomUUID(),
      arrival = randomUUID();
    const waybill = randomUUID(),
      receipt = randomUUID(),
      unit = randomUUID();
    const client = await db.owner.connect();
    try {
      // This is a rollback-only source projection fixture. No stock or business command is posted.
      await client.query('BEGIN');
      await client.query(
        "INSERT INTO procurement.inbound_catalogue_option(installation_id,authority_scope,option_id,catalogue_kind,label,binding,issuer,subject,actor_role,request_id,idempotency_key) VALUES($1,$1,$2,'MATERIAL_TYPE',$3,'{}','synthetic','synthetic','ACT-PROC',$4,$5)",
        [installation, option, 'Synthetic coil name', randomUUID(), randomUUID()],
      );
      await client.query(
        "INSERT INTO procurement.inbound_arrival(installation_id,authority_scope,arrival_id,arrival_jy,arrival_jm,arrival_jd,unit_count,waybill_count,receipt_count,origin_net_kg_text,weight_source_waybill_id,binding,issuer,subject,actor_role,request_id,idempotency_key) VALUES($1,$1,$2,1403,1,1,1,1,1,'100',$3,'{}','synthetic','synthetic','ACT-WH',$4,$5)",
        [installation, arrival, waybill, randomUUID(), randomUUID()],
      );
      await client.query(
        "INSERT INTO procurement.inbound_waybill(installation_id,authority_scope,waybill_id,arrival_id,position,declared_waybill_count,reference) VALUES($1,$1,$2,$3,1,1,'UAT02-WB')",
        [installation, waybill, arrival],
      );
      await client.query(
        "INSERT INTO procurement.inbound_warehouse_receipt(installation_id,authority_scope,receipt_id,arrival_id,position,declared_receipt_count,reference) VALUES($1,$1,$2,$3,1,1,'UAT02-RECEIPT')",
        [installation, receipt, arrival],
      );
      const actual = {
        materialType: { optionId: option, label: 'Synthetic coil name' },
        widthM: '1.20',
        thicknessMm: '0.35',
        unitWeightKg: '100',
      };
      await client.query(
        "INSERT INTO procurement.inbound_received_unit(installation_id,authority_scope,received_unit_id,arrival_id,position,declared_unit_count,waybill_id,receipt_id,internal_system_code,product_number,association_kind,actual,comparison,acceptance,material_type_option_id,technical_type,accepted_unit_weight_kg_text,location_id,binding,issuer,subject,actor_role,request_id,idempotency_key) VALUES($1,$1,$2,$3,1,1,$4,$5,'UAT02-UNIT','UAT02-PRODUCT','UNLINKED',$6,'{}','{\"confirmed\":true,\"unordered\":true}',$7,'COIL','100',$8,'{}','synthetic','synthetic','ACT-WH',$9,$10)",
        [
          installation,
          unit,
          arrival,
          waybill,
          receipt,
          JSON.stringify(actual),
          option,
          randomUUID(),
          randomUUID(),
          randomUUID(),
        ],
      );
      const row = await client.query(
        'SELECT material_name,width_m,thickness_mm,length_m,grade,color FROM procurement.sales_source_specs WHERE installation_id=$1 AND authority_scope=$1 AND arrival_id=$2 AND received_unit_id=$3',
        [installation, arrival, unit],
      );
      assert.deepEqual(row.rows, [
        {
          material_name: 'Synthetic coil name',
          width_m: '1.20',
          thickness_mm: '0.35',
          length_m: null,
          grade: null,
          color: null,
        },
      ]);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
    assert.equal(
      (
        await db.owner.query(
          'SELECT 1 FROM procurement.inbound_received_unit WHERE installation_id=$1 AND received_unit_id=$2',
          [installation, unit],
        )
      ).rowCount,
      0,
    );
  });
});
