import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { withDatabase } from '../support/database-fixture.js';
import { mesBrowserHarness, mesAccounts, mesFacts } from '../support/mes-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed, installation } from '../support/receipt-harness.js';

void test('station responsibility validates eligibility and serializes station/operator uniqueness without granting execution', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const account = async (username: string) =>
        (
          await db.owner.query<{ account_id: string }>(
            'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
            [installation, username],
          )
        ).rows[0]!.account_id;
      const punch = await account('sales.' + mesAccounts[0]);
      const second = await account('sales.' + mesAccounts[1]);
      await db.owner.query(
        "INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key) VALUES($1,$1,$2,'PUNCH')",
        [installation, second],
      );
      const set = (
        station: string,
        operatorAccountId: string,
        expectedAssignmentId: string | null = null,
      ) =>
        productionCommand('SetStationResponsibility', randomUUID(), {
          station,
          operatorAccountId,
          expectedAssignmentId,
        });
      const operator = await h.app.identity.context(
        h.people.tokens.get(mesAccounts[0])!,
        'ACT-OP',
        h.people.customerId,
      );
      assert.equal((await h.run(set('PUNCH', punch), operator)).status, 'admission-denied');
      completed(await h.run(set('ANGLE_SHEAR', punch)), 'rejected');
      completed(await h.run(set('PUNCH', randomUUID())), 'rejected');
      const competing = await Promise.all([
        h.run(set('PUNCH', punch)),
        h.run(set('PUNCH', second)),
      ]);
      const outcomes = competing.map((r) => {
        assert.equal(r.status, 'completed');
        return r.status === 'completed' ? r.result.outcome : '';
      });
      assert.deepEqual(outcomes.sort(), ['accepted', 'rejected']);
      const active = (
        await db.owner.query<{ assignment_id: string; account_id: string }>(
          'SELECT assignment_id,account_id FROM production.station_responsibility WHERE ended_at IS NULL',
        )
      ).rows;
      assert.equal(active.length, 1);
      completed(
        await h.run(productionCommand('EndStationResponsibility', active[0]!.assignment_id)),
        'accepted',
      );
      await db.owner.query(
        "INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key) VALUES($1,$1,$2,'ANGLE_SHEAR')",
        [installation, punch],
      );
      const twoStations = await Promise.all([
        h.run(set('PUNCH', punch)),
        h.run(set('ANGLE_SHEAR', punch)),
      ]);
      assert.deepEqual(
        twoStations
          .map((r) => {
            assert.equal(r.status, 'completed');
            return r.status === 'completed' ? r.result.outcome : '';
          })
          .sort(),
        ['accepted', 'rejected'],
      );
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM production.station_responsibility WHERE ended_at IS NULL AND account_id=$1',
            [punch],
          )
        ).rows[0]?.n,
        1,
      );
      completed(await h.run(set('GUILLOTINE_1M', second)), 'accepted');
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM production.station_responsibility WHERE ended_at IS NULL',
          )
        ).rows[0]?.n,
        2,
      );
    } finally {
      await h.close();
    }
  }));

void test('idle station reassignment denies a stale operator session while preserving station work and material', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const accounts = (
        await db.owner.query<{ username: string; account_id: string }>(
          'SELECT username,account_id FROM identity.account WHERE installation_id=$1 AND username=ANY($2::text[])',
          [installation, ['sales.' + mesAccounts[0], 'sales.' + mesAccounts[1]]],
        )
      ).rows;
      const first = accounts.find((row) => row.username === 'sales.' + mesAccounts[0])!.account_id;
      const replacement = accounts.find(
        (row) => row.username === 'sales.' + mesAccounts[1],
      )!.account_id;
      await db.owner.query(
        "INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key) VALUES($1,$1,$2,'PUNCH')",
        [installation, replacement],
      );
      const assignmentId = randomUUID();
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', assignmentId, {
            station: 'PUNCH',
            operatorAccountId: first,
            expectedAssignmentId: null,
          }),
        ),
        'accepted',
      );
      const stale = await h.app.identity.context(
        h.people.tokens.get(mesAccounts[0])!,
        'ACT-OP',
        h.people.customerId,
      );
      const f = await h.released(['PUNCH'], 'UAT10-REASSIGN-' + randomUUID(), '110', '110');
      const replacementAssignmentId = randomUUID();
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', replacementAssignmentId, {
            station: 'PUNCH',
            operatorAccountId: replacement,
            expectedAssignmentId: assignmentId,
          }),
        ),
        'accepted',
      );
      const denied = await h.run(
        productionCommand('BeginStationInstruction', f.operations[0]!.id, { revision: 1 }),
        stale,
      );
      assert.equal(denied.status, 'admission-denied');
      if (denied.status === 'admission-denied') assert.equal(denied.family, 'GUARD_ACTOR');
      assert.equal(
        (
          await db.owner.query<{ state: string }>(
            'SELECT state FROM production.operation WHERE operation_id=$1',
            [f.operations[0]!.id],
          )
        ).rows[0]?.state,
        'PLANNED',
      );
      const fresh = await h.app.identity.context(
        h.people.tokens.get(mesAccounts[1])!,
        'ACT-OP',
        h.people.customerId,
      );
      completed(
        await h.run(
          productionCommand('BeginStationInstruction', f.operations[0]!.id, { revision: 1 }),
          fresh,
        ),
        'accepted',
      );
      assert.ok(
        (
          await db.owner.query<{ ended_at: Date | null }>(
            'SELECT ended_at FROM production.station_responsibility WHERE assignment_id=$1',
            [assignmentId],
          )
        ).rows[0]?.ended_at,
      );
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM production.source_fact WHERE operation_id=$1 AND kind='CONSUMPTION'",
            [f.operations[0]!.id],
          )
        ).rows[0]?.n,
        0,
      );
      const result = productionCommand('ConfirmStationInstruction', f.operations[0]!.id, {
        revision: 1,
        inputs: [{ unitId: f.source.unitId, kg: '110' }],
        output: { kg: '110' },
      });
      completed(await h.run(result, fresh), 'accepted');
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', randomUUID(), {
            station: 'PUNCH',
            operatorAccountId: first,
            expectedAssignmentId: replacementAssignmentId,
          }),
        ),
        'accepted',
      );
      const facts = await mesFacts(db, f.orderId);
      const staleReplay = await h.run(result, fresh);
      assert.equal(staleReplay.status, 'admission-denied');
      if (staleReplay.status === 'admission-denied')
        assert.equal(staleReplay.family, 'GUARD_ACTOR');
      assert.deepEqual(await mesFacts(db, f.orderId), facts);
    } finally {
      await h.close();
    }
  }));

void test('station responsibility persists across logout and prevents routine reassignment of in-progress work', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const account = (
        await db.owner.query<{ account_id: string }>(
          'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
          [installation, 'sales.' + mesAccounts[0]],
        )
      ).rows[0]!.account_id;
      const assignmentId = randomUUID();
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', assignmentId, {
            station: 'PUNCH',
            operatorAccountId: account,
            expectedAssignmentId: null,
          }),
        ),
        'accepted',
      );
      await h.app.identity.logout(h.people.tokens.get(mesAccounts[0])!);
      const login = await h.app.identity.login(
        'sales.' + mesAccounts[0],
        'synthetic sales individual password',
      );
      const actor = await h.app.identity.context(login.token, 'ACT-OP', h.people.customerId);
      assert.equal(
        (
          await db.owner.query<{ account_id: string }>(
            'SELECT account_id FROM production.station_responsibility WHERE assignment_id=$1 AND ended_at IS NULL',
            [assignmentId],
          )
        ).rows[0]?.account_id,
        account,
      );
      const f = await h.released(['PUNCH'], 'UAT10-STATION-' + randomUUID(), '110', '110');
      completed(
        await h.run(
          productionCommand('BeginStationInstruction', f.operations[0]!.id, { revision: 1 }),
          actor,
        ),
        'accepted',
      );
      completed(
        await h.run(productionCommand('EndStationResponsibility', assignmentId)),
        'rejected',
      );
      assert.equal(
        (
          await db.owner.query<{ ended_at: Date | null }>(
            'SELECT ended_at FROM production.station_responsibility WHERE assignment_id=$1',
            [assignmentId],
          )
        ).rows[0]?.ended_at,
        null,
      );
      await db.owner.query(
        "DELETE FROM identity.operator_station_grant WHERE installation_id=$1 AND account_id=$2 AND station_key='PUNCH'",
        [installation, account],
      );
      const revoked = await h.run(
        productionCommand('ConfirmStationInstruction', f.operations[0]!.id, {
          revision: 1,
          inputs: [{ unitId: f.source.unitId, kg: '110' }],
          output: { kg: '110' },
        }),
        actor,
      );
      assert.equal(revoked.status, 'admission-denied');
      await db.owner.query(
        "INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key) VALUES($1,$1,$2,'PUNCH')",
        [installation, account],
      );
      await db.owner.query(
        'UPDATE identity.account SET enabled=false WHERE installation_id=$1 AND account_id=$2',
        [installation, account],
      );
      assert.equal(
        (
          await h.run(
            productionCommand('ConfirmStationInstruction', f.operations[0]!.id, {
              revision: 1,
              inputs: [{ unitId: f.source.unitId, kg: '110' }],
              output: { kg: '110' },
            }),
            actor,
          )
        ).status,
        'admission-denied',
      );
      assert.equal(
        (
          await db.owner.query<{ state: string }>(
            'SELECT state FROM production.operation WHERE operation_id=$1',
            [f.operations[0]!.id],
          )
        ).rows[0]?.state,
        'IN_PROGRESS',
      );
      assert.equal(
        (
          await db.owner.query<{ n: number }>(
            "SELECT count(*)::int AS n FROM production.source_fact WHERE operation_id=$1 AND kind='CONSUMPTION'",
            [f.operations[0]!.id],
          )
        ).rows[0]?.n,
        0,
      );
    } finally {
      await h.close();
    }
  }));
