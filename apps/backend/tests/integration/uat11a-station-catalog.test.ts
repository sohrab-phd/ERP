import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { CommandRegistry, executeCommand } from '@navard/shared-kernel';
import { PostgresStationCatalog } from '../../src/infrastructure/postgresql/station-catalog.js';
import { PostgresProductionStore } from '../../src/infrastructure/postgresql/production-store.js';
import { PostgresIdentityStore } from '../../src/infrastructure/postgresql/identity-store.js';
import { transactionClient } from '../../src/infrastructure/postgresql/transaction.js';
import {
  IdentityAuthorization,
  IdentityService,
  hashPassword,
} from '../../src/modules/identity/index.js';
import { stationCatalogCommand } from '../../src/modules/production/index.js';
import { withDatabase } from '../support/database-fixture.js';

void test('physical stations retain independent identities, revision and historical lifecycle', async () => {
  await withDatabase(async (db) => {
    const catalog = new PostgresStationCatalog(),
      installation = randomUUID(),
      authority = randomUUID();
    const first = randomUUID(),
      second = randomUUID();
    const session = await db.transactions.begin();
    try {
      assert.deepEqual(await catalog.list(session.context, installation, authority), []);
      const create = (stationId: string, displayName: string) =>
        catalog.save(session.context, installation, authority, {
          stationId,
          displayName,
          description: null,
          active: true,
          expectedRevision: null,
        });
      assert.equal((await create(first, 'پانچ یک')).revision, 1);
      assert.equal((await create(second, 'پانچ دو')).revision, 1);
      assert.equal((await catalog.list(session.context, installation, authority)).length, 2);
      const historical = randomUUID();
      await transactionClient(session.context).query(
        `INSERT INTO production.station_catalog(installation_id,authority_scope,station_id,display_name,operation_type)
         VALUES($1,$2,$3,'Historical','PUNCH')`,
        [installation, authority, historical],
      );
      await catalog.save(session.context, installation, authority, {
        stationId: historical,
        displayName: 'Historical renamed',
        description: 'Preserved reference',
        active: true,
        expectedRevision: 1,
      });
      const history = await transactionClient(session.context).query(
        'SELECT operation_type,description FROM production.station_catalog WHERE station_id=$1',
        [historical],
      );
      assert.deepEqual(history.rows[0], {
        operation_type: 'PUNCH',
        description: 'Preserved reference',
      });
      assert.equal(
        (
          await catalog.save(session.context, installation, authority, {
            stationId: first,
            displayName: 'پانچ شمال',
            description: null,
            active: true,
            expectedRevision: 1,
          })
        ).revision,
        2,
      );
      await assert.rejects(() =>
        catalog.save(session.context, installation, authority, {
          stationId: first,
          displayName: 'stale',
          description: null,
          active: false,
          expectedRevision: 1,
        }),
      );
      await assert.rejects(() =>
        catalog.save(session.context, installation, authority, {
          stationId: first,
          displayName: 'پانچ شمال',
          description: 'invalid\u0000description',
          active: true,
          expectedRevision: 2,
        }),
      );
      assert.equal(
        (
          await catalog.save(session.context, installation, authority, {
            stationId: second,
            displayName: 'پانچ دو',
            description: null,
            active: false,
            expectedRevision: 1,
          })
        ).active,
        false,
      );
      const rows = await catalog.list(session.context, installation, authority);
      assert.equal(rows.find((row) => row.stationId === first)?.displayName, 'پانچ شمال');
      assert.equal(rows.find((row) => row.stationId === second)?.active, false);
      await session.commit();
    } finally {
      await session.release();
    }
  });
});

void test('only a current administrator can configure and replay station changes', async () => {
  await withDatabase(async (db) => {
    const installation = randomUUID(),
      authority = randomUUID(),
      account = randomUUID();
    const password = 'synthetic account password';
    await db.owner.query(
      'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5)',
      [installation, account, randomUUID(), 'station.fixture.admin', await hashPassword(password)],
    );
    await db.owner.query(
      "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role) VALUES($1,$2,$3,'ACT-SEC')",
      [installation, account, authority],
    );
    const catalog = new PostgresStationCatalog();
    const identity = new IdentityService(
      new PostgresIdentityStore(db.runtime),
      db.transactions,
      installation,
      authority,
      undefined,
      catalog,
    );
    const session = await identity.login('station.fixture.admin', password);
    const admin = await identity.context(session.token, 'ACT-SEC');
    const policy = {
      command: 'SavePhysicalStation',
      version: 1,
      roles: ['ACT-SEC' as const],
      canTarget: () => Promise.resolve(true),
      canDisclose: () => Promise.resolve(true),
    };
    const authorization = new IdentityAuthorization(identity, [policy]);
    const ports = {
      registry: new CommandRegistry([stationCatalogCommand(catalog)]),
      transactions: db.transactions,
      outcomes: db.outcomes,
      audits: db.audit,
      authorization,
      recoveryFence: { permitsAdmission: () => Promise.resolve(true) },
    };
    const request = {
      command: 'SavePhysicalStation',
      contract_version: 1,
      idempotency_key: randomUUID(),
      target: { kind: 'physical-station', id: randomUUID() },
      payload: {
        displayName: 'Station A',
        description: null,
        active: true,
        expectedRevision: null,
      },
      preconditions: {},
    };
    assert.equal(await identity.canExecuteBusiness(admin), false);
    const first = await executeCommand(JSON.stringify(request), admin, ports);
    assert.equal(first.status, 'completed');
    if (first.status === 'completed') assert.equal(first.result.outcome, 'accepted');
    assert.equal((await executeCommand(JSON.stringify(request), admin, ports)).status, 'completed');
    const withoutDescription = {
      ...request,
      idempotency_key: randomUUID(),
      target: { kind: 'physical-station', id: randomUUID() },
      payload: { displayName: 'No description', active: true, expectedRevision: null },
    };
    const optionalDescription = await executeCommand(
      JSON.stringify(withoutDescription),
      admin,
      ports,
    );
    assert.equal(optionalDescription.status, 'completed');
    if (optionalDescription.status === 'completed')
      assert.equal(optionalDescription.result.outcome, 'accepted');
    // Simulate a durable v1 outcome recorded before the upgrade, then replay
    // the identical old payload through the current registry.
    const oldRequest = {
      ...request,
      idempotency_key: randomUUID(),
      target: { kind: 'physical-station', id: randomUUID() },
      payload: {
        displayName: 'Historical command',
        operationType: 'PUNCH',
        active: true,
        expectedRevision: null,
      },
    };
    const currentContract = stationCatalogCommand(catalog);
    const priorContract = {
      ...currentContract,
      execute: () =>
        Promise.resolve({
          outcome: 'accepted' as const,
          event: 'PhysicalStationConfigured',
          factIdentity: oldRequest.target.id,
        }),
    };
    const previous = await executeCommand(JSON.stringify(oldRequest), admin, {
      ...ports,
      registry: new CommandRegistry([priorContract]),
    });
    assert.equal(previous.status, 'completed');
    const replay = await executeCommand(JSON.stringify(oldRequest), admin, ports);
    assert.equal(replay.status, 'completed');
    if (replay.status === 'completed') assert.equal(replay.replayed, true);
    const obsolete = await executeCommand(
      JSON.stringify({ ...oldRequest, idempotency_key: randomUUID() }),
      admin,
      ports,
    );
    assert.equal(obsolete.status, 'completed');
    if (obsolete.status === 'completed') assert.equal(obsolete.result.outcome, 'rejected');
    await db.owner.query(
      "DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND actor_role='ACT-SEC'",
      [installation, account],
    );
    assert.equal(
      (await executeCommand(JSON.stringify(request), admin, ports)).status,
      'admission-denied',
    );
    assert.equal(
      (
        await executeCommand(
          JSON.stringify({ ...request, idempotency_key: randomUUID() }),
          admin,
          ports,
        )
      ).status,
      'admission-denied',
    );
  });
});

void test('deactivation waits for concurrent route creation and rejects unfinished work', async () => {
  await withDatabase(async (db) => {
    const catalog = new PostgresStationCatalog(),
      installation = randomUUID(),
      authority = randomUUID();
    const station = randomUUID(),
      order = randomUUID(),
      customer = randomUUID(),
      sales = randomUUID(),
      item = randomUUID(),
      operation = randomUUID();
    const setup = await db.transactions.begin();
    await catalog.save(setup.context, installation, authority, {
      stationId: station,
      displayName: 'Station A',
      description: null,
      active: true,
      expectedRevision: null,
    });
    await setup.commit();
    await setup.release();

    const planning = await db.transactions.begin(),
      deactivation = await db.transactions.begin();
    try {
      assert.equal(
        await catalog.requireActive(planning.context, installation, authority, station),
        true,
      );
      const pending = catalog
        .save(deactivation.context, installation, authority, {
          stationId: station,
          displayName: 'Station A',
          description: null,
          active: false,
          expectedRevision: 1,
        })
        .then(
          () => 'accepted',
          () => 'rejected',
        );
      let waiting = false;
      for (let attempt = 0; attempt < 30 && !waiting; attempt++) {
        const locks = await db.owner.query<{ waiting: boolean }>(
          "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted) AS waiting",
        );
        waiting = locks.rows[0]!.waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.equal(waiting, true, 'deactivation must wait for the planning transaction');
      const client = transactionClient(planning.context);
      const record = {
        id: order,
        customerId: customer,
        salesOrderId: sales,
        itemId: item,
        state: 'DRAFT',
        routeVersion: 0,
        route: [],
      };
      await client.query(
        `INSERT INTO production.production_order(installation_id,authority_scope,customer_id,order_id,sales_order_id,item_id,record,state)
        VALUES($1,$2,$3,$4,$5,$6,$7,'DRAFT')`,
        [installation, authority, customer, order, sales, item, record],
      );
      await client.query(
        `UPDATE production.production_order SET state='PLANNED',record=$5 WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4`,
        [
          installation,
          authority,
          customer,
          order,
          { ...record, state: 'PLANNED', routeVersion: 1, route: [{ id: operation, station }] },
        ],
      );
      await planning.commit();
      assert.equal(await pending, 'rejected');
      await deactivation.rollback();
    } finally {
      await planning.release();
      await deactivation.release();
    }
  });
});

void test('planning waits for committed deactivation and rejects the inactive station', async () => {
  await withDatabase(async (db) => {
    const catalog = new PostgresStationCatalog();
    const installation = randomUUID(),
      authority = randomUUID(),
      station = randomUUID();
    const setup = await db.transactions.begin();
    await catalog.save(setup.context, installation, authority, {
      stationId: station,
      displayName: 'Station A',
      description: null,
      active: true,
      expectedRevision: null,
    });
    await setup.commit();
    await setup.release();
    const deactivation = await db.transactions.begin();
    const planning = await db.transactions.begin();
    try {
      await catalog.save(deactivation.context, installation, authority, {
        stationId: station,
        displayName: 'Station A',
        description: null,
        active: false,
        expectedRevision: 1,
      });
      const pending = catalog.requireActive(planning.context, installation, authority, station);
      let waiting = false;
      for (let attempt = 0; attempt < 30 && !waiting; attempt++) {
        waiting = (
          await db.owner.query<{ waiting: boolean }>(
            "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted) AS waiting",
          )
        ).rows[0]!.waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.equal(waiting, true, 'planning must wait for deactivation');
      await deactivation.commit();
      assert.equal(await pending, false);
      await planning.rollback();
    } finally {
      await deactivation.release();
      await planning.release();
    }
  });
});

void test('assignment and deactivation serialize, and an assigned station remains active', async () => {
  await withDatabase(async (db) => {
    const catalog = new PostgresStationCatalog(),
      production = new PostgresProductionStore();
    const installation = randomUUID(),
      authority = randomUUID(),
      station = randomUUID();
    const account = randomUUID(),
      person = randomUUID();
    const setup = await db.transactions.begin();
    await catalog.save(setup.context, installation, authority, {
      stationId: station,
      displayName: 'Station A',
      description: null,
      active: true,
      expectedRevision: null,
    });
    await setup.commit();
    await setup.release();
    await db.owner.query(
      'INSERT INTO identity.account(installation_id,account_id,person_id,username,password_hash) VALUES($1,$2,$3,$4,$5)',
      [
        installation,
        account,
        person,
        'station.race.operator',
        await hashPassword('synthetic password'),
      ],
    );
    await db.owner.query(
      "INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role) VALUES($1,$2,$3,'ACT-OP')",
      [installation, account, authority],
    );
    await db.owner.query(
      'INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key) VALUES($1,$2,$3,$4)',
      [installation, authority, account, station],
    );
    const assignment = await db.transactions.begin(),
      deactivation = await db.transactions.begin();
    try {
      await production.manageStationResponsibility({
        transaction: assignment.context,
        actor: {
          installationId: installation,
          authorityScopeId: authority,
          principal: { issuer: 'test', subject: randomUUID() },
          actorRole: 'ACT-PLAN',
          requestId: randomUUID(),
        },
        request: {
          command: 'SetStationResponsibility',
          contract_version: 1,
          idempotency_key: randomUUID(),
          target: { kind: 'station-assignment', id: randomUUID() },
          payload: { station, operatorAccountId: account, expectedAssignmentId: null },
          preconditions: {},
        },
      });
      const pending = catalog
        .save(deactivation.context, installation, authority, {
          stationId: station,
          displayName: 'Station A',
          description: null,
          active: false,
          expectedRevision: 1,
        })
        .then(
          () => 'accepted',
          () => 'rejected',
        );
      let waiting = false;
      for (let attempt = 0; attempt < 30 && !waiting; attempt++) {
        waiting = (
          await db.owner.query<{ waiting: boolean }>(
            "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted) AS waiting",
          )
        ).rows[0]!.waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.equal(waiting, true, 'deactivation must wait for assignment');
      await assignment.commit();
      assert.equal(await pending, 'rejected');
      await deactivation.rollback();
      const state = await db.owner.query<{ active: boolean; assignments: number }>(
        `SELECT c.active,(SELECT count(*)::int FROM production.station_responsibility r WHERE r.installation_id=c.installation_id AND r.authority_scope=c.authority_scope AND r.station=c.station_id AND r.ended_at IS NULL) AS assignments
         FROM production.station_catalog c WHERE c.installation_id=$1 AND c.authority_scope=$2 AND c.station_id=$3`,
        [installation, authority, station],
      );
      assert.deepEqual(state.rows[0], { active: true, assignments: 1 });
    } finally {
      await assignment.release();
      await deactivation.release();
    }
  });
});

void test('direct station update waits for route commit and sees dependency', async () => {
  await withDatabase(async (db) => {
    const catalog = new PostgresStationCatalog();
    const installation = randomUUID(),
      authority = randomUUID(),
      station = randomUUID();
    const order = randomUUID(),
      customer = randomUUID(),
      sales = randomUUID(),
      item = randomUUID(),
      operation = randomUUID();
    const setup = await db.transactions.begin();
    await catalog.save(setup.context, installation, authority, {
      stationId: station,
      displayName: 'Station A',
      description: null,
      active: true,
      expectedRevision: null,
    });
    const record = {
      id: order,
      customerId: customer,
      salesOrderId: sales,
      itemId: item,
      state: 'DRAFT',
      routeVersion: 0,
      route: [],
    };
    await transactionClient(setup.context).query(
      `INSERT INTO production.production_order(installation_id,authority_scope,customer_id,order_id,sales_order_id,item_id,record,state) VALUES($1,$2,$3,$4,$5,$6,$7,'DRAFT')`,
      [installation, authority, customer, order, sales, item, record],
    );
    await setup.commit();
    await setup.release();
    const route = await db.transactions.begin(),
      deactivate = await db.transactions.begin();
    try {
      assert.equal(
        await catalog.requireActive(route.context, installation, authority, station),
        true,
      );
      const competing = transactionClient(deactivate.context);
      const pid = (await competing.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
        .rows[0]!.pid;
      const pending = competing
        .query(
          'UPDATE production.station_catalog SET active=false,revision=revision+1 WHERE installation_id=$1 AND authority_scope=$2 AND station_id=$3',
          [installation, authority, station],
        )
        .then(
          () => 'accepted',
          () => 'rejected',
        );
      let waiting = false;
      for (let attempt = 0; attempt < 30 && !waiting; attempt++) {
        waiting = (
          await db.owner.query<{ waiting: boolean }>(
            "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND locktype='advisory' AND NOT granted) AS waiting",
            [pid],
          )
        ).rows[0]!.waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.equal(waiting, true);
      await transactionClient(route.context).query(
        `UPDATE production.production_order SET state='PLANNED',record=$5 WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4`,
        [
          installation,
          authority,
          customer,
          order,
          { ...record, state: 'PLANNED', routeVersion: 1, route: [{ id: operation, station }] },
        ],
      );
      await route.commit();
      assert.equal(
        await pending,
        'rejected',
        'direct deactivation must see the newly committed route',
      );
      await deactivate.rollback();
    } finally {
      await route.release();
      await deactivate.release();
    }
  });
});

void test('direct route update waits for deactivation and sees inactive station', async () => {
  await withDatabase(async (db) => {
    const catalog = new PostgresStationCatalog();
    const installation = randomUUID(),
      authority = randomUUID(),
      station = randomUUID();
    const order = randomUUID(),
      customer = randomUUID(),
      sales = randomUUID(),
      item = randomUUID(),
      operation = randomUUID();
    const setup = await db.transactions.begin();
    await catalog.save(setup.context, installation, authority, {
      stationId: station,
      displayName: 'Station A',
      description: null,
      active: true,
      expectedRevision: null,
    });
    const record = {
      id: order,
      customerId: customer,
      salesOrderId: sales,
      itemId: item,
      state: 'DRAFT',
      routeVersion: 0,
      route: [],
    };
    await transactionClient(setup.context).query(
      `INSERT INTO production.production_order(installation_id,authority_scope,customer_id,order_id,sales_order_id,item_id,record,state) VALUES($1,$2,$3,$4,$5,$6,$7,'DRAFT')`,
      [installation, authority, customer, order, sales, item, record],
    );
    await setup.commit();
    await setup.release();
    const deactivate = await db.transactions.begin(),
      route = await db.transactions.begin();
    try {
      await transactionClient(deactivate.context).query(
        'UPDATE production.station_catalog SET active=false,revision=revision+1 WHERE installation_id=$1 AND authority_scope=$2 AND station_id=$3',
        [installation, authority, station],
      );
      const competing = transactionClient(route.context);
      const pid = (await competing.query<{ pid: number }>('SELECT pg_backend_pid() AS pid'))
        .rows[0]!.pid;
      const pending = competing
        .query(
          `UPDATE production.production_order SET state='PLANNED',record=$5 WHERE installation_id=$1 AND authority_scope=$2 AND customer_id=$3 AND order_id=$4`,
          [
            installation,
            authority,
            customer,
            order,
            { ...record, state: 'PLANNED', routeVersion: 1, route: [{ id: operation, station }] },
          ],
        )
        .then(
          () => 'accepted',
          () => 'rejected',
        );
      let waiting = false;
      for (let attempt = 0; attempt < 30 && !waiting; attempt++) {
        waiting = (
          await db.owner.query<{ waiting: boolean }>(
            "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE pid=$1 AND locktype='advisory' AND NOT granted) AS waiting",
            [pid],
          )
        ).rows[0]!.waiting;
        if (!waiting) await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.equal(waiting, true);
      await deactivate.commit();
      assert.equal(
        await pending,
        'rejected',
        'direct planning must see the committed deactivation',
      );
      await route.rollback();
    } finally {
      await route.release();
      await deactivate.release();
    }
  });
});
