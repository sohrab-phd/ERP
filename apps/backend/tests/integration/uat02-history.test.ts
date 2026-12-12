import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import { salesPeople, salesHarness, salesCommand } from '../support/sales-harness.js';
import { completed } from '../support/receipt-harness.js';

const factory = '44444444-4444-4444-8444-444444444444';
const code = (expected: string) => (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === expected;

void test('referenced catalogue identities remain protected by database constraints and runtime privileges', async () => {
  await withDatabase(async (db) => {
    const material = randomUUID(),
      color = randomUUID(),
      grade = randomUUID();
    for (const [id, kind, label] of [
      [material, 'MATERIAL_TYPE', 'Synthetic coil'],
      [color, 'COLOR', 'Synthetic color'],
      [grade, 'QUALITY_GRADE', 'Synthetic grade'],
    ]) {
      await db.owner.query(
        'INSERT INTO procurement.inbound_catalogue_option(installation_id,authority_scope,option_id,catalogue_kind,label,binding,issuer,subject,actor_role,request_id,idempotency_key) VALUES($1,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
        [
          factory,
          id,
          kind,
          label,
          '{}',
          'synthetic',
          'synthetic',
          'ACT-PROC',
          randomUUID(),
          randomUUID(),
        ],
      );
    }
    const order = randomUUID(),
      line = randomUUID();
    const client = await db.owner.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        "INSERT INTO procurement.operational_purchase_order(installation_id,authority_scope,order_id,order_reference,registration_jy,registration_jm,registration_jd,line_count,binding,issuer,subject,actor_role,request_id,idempotency_key) VALUES($1,$1,$2,'UAT02-REFERENCE',1403,1,1,1,'{}','synthetic','synthetic','ACT-PROC',$3,$4)",
        [factory, order, randomUUID(), randomUUID()],
      );
      await client.query(
        "INSERT INTO procurement.operational_purchase_order_line(installation_id,authority_scope,order_id,line_id,declared_line_count,position,material_type_option_id,color_option_id,quality_grade_option_id,width_m_text,thickness_mm_text,unit_weight_kg_text,ordered_unit_count_text) VALUES($1,$1,$2,$3,1,1,$4,$5,$6,'1.2','0.35','100','1')",
        [factory, order, line, material, color, grade],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    for (const id of [material, color, grade]) {
      await assert.rejects(
        db.owner.query(
          'DELETE FROM procurement.inbound_catalogue_option WHERE installation_id=$1 AND option_id=$2',
          [factory, id],
        ),
        code('23503'),
      );
      await assert.rejects(
        db.runtime.query(
          'UPDATE procurement.inbound_catalogue_option SET label=$3 WHERE installation_id=$1 AND option_id=$2',
          [factory, id, 'Changed'],
        ),
        code('42501'),
      );
      await assert.rejects(
        db.runtime.query(
          'DELETE FROM procurement.inbound_catalogue_option WHERE installation_id=$1 AND option_id=$2',
          [factory, id],
        ),
        code('42501'),
      );
    }
    for (const invalid of [randomUUID(), color]) {
      await assert.rejects(
        db.owner.query(
          'UPDATE procurement.operational_purchase_order_line SET material_type_option_id=$1 WHERE installation_id=$2 AND line_id=$3',
          [invalid, factory, line],
        ),
        code('23503'),
      );
    }
    const saved = await db.owner.query(
      'SELECT material_type_option_id,color_option_id,quality_grade_option_id,width_m_text,thickness_mm_text,unit_weight_kg_text FROM procurement.operational_purchase_order_line WHERE installation_id=$1 AND line_id=$2',
      [factory, line],
    );
    assert.deepEqual(saved.rows, [
      {
        material_type_option_id: material,
        color_option_id: color,
        quality_grade_option_id: grade,
        width_m_text: '1.2',
        thickness_mm_text: '0.35',
        unit_weight_kg_text: '100',
      },
    ]);
  });
});

void test('a customer referenced by an existing sales record cannot be deleted', async () => {
  await withDatabase(async (db) => {
    const people = await salesPeople(db);
    const h = salesHarness(db, people.identity);
    const draft = salesCommand(people.customerId);
    completed(await h.run(draft, people.actor), 'accepted');
    await assert.rejects(
      db.owner.query('DELETE FROM sales.customer WHERE customer_id=$1', [people.customerId]),
      code('23503'),
    );
    await assert.rejects(
      db.runtime.query('DELETE FROM sales.customer WHERE customer_id=$1', [people.customerId]),
      code('42501'),
    );
    const row = await db.owner.query(
      'SELECT customer_id,customer_name FROM sales.sales_order WHERE order_id=$1',
      [draft.target.id],
    );
    assert.deepEqual(row.rows, [
      { customer_id: people.customerId, customer_name: 'Synthetic factory customer' },
    ]);
  });
});
