import assert from 'node:assert/strict';
import test from 'node:test';
import { IdentityError, IdentityService } from '../../src/modules/identity/index.js';
import { PostgresIdentityStore } from '../../src/infrastructure/postgresql/identity-store.js';
import { stations } from '../../src/modules/production/index.js';
import { withDatabase, seedProductionStations } from '../support/database-fixture.js';
import { browserHarness, browserTestPassword } from '../support/browser-harness.js';
import { installation } from '../support/receipt-harness.js';

void test('MAN0105A catalog is administrator-only, reflects production stations, rejects stale additions', () =>
  withDatabase(async (db) => {
    await seedProductionStations(db, installation, installation, stations);
    const h = await browserHarness(db);
    try {
      const admin = (await h.app.identity.login('receipt.act-sec', browserTestPassword)).token;
      const worker = (await h.app.identity.login('receipt.act-wh', browserTestPassword)).token;
      const request = (token: string) =>
        fetch(h.origin + '/identity/assignment-catalog', {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: '{}',
        });
      assert.equal((await request(worker)).status, 403);
      const response = await request(admin);
      assert.equal(response.status, 200);
      const catalog = (await response.json()) as {
        roles: { role: string; customerScope: string; productionDisposition: boolean }[];
        stations: { station: string }[];
      };
      assert.deepEqual(
        catalog.stations.map((s) => s.station),
        [...stations],
      );
      assert.equal(catalog.roles.find((r) => r.role === 'ACT-CUST')?.customerScope, 'required');
      assert.equal(catalog.roles.find((r) => r.role === 'ACT-PLAN')?.productionDisposition, false);
      const user = await h.app.identity.createAccount(admin, {
        username: 'catalog.worker',
        displayName: 'کارمند',
        password: 'abcdef',
      });
      await assert.rejects(
        h.app.identity.setOperatorStation(admin, {
          accountId: user.accountId,
          station: 'UNKNOWN_STATION',
          enabled: true,
        }),
        (e: unknown) => e instanceof IdentityError && e.kind === 'invalid',
      );
      await assert.rejects(
        h.app.identity.setOperatorStation(admin, {
          accountId: user.accountId,
          station: stations[0],
          enabled: true,
        }),
        (e: unknown) => e instanceof IdentityError && e.kind === 'conflict',
      );
      await h.app.identity.setOperatorStation(admin, {
        accountId: user.accountId,
        station: 'UNKNOWN_STATION',
        enabled: false,
      });
      await db.owner.query(
        'INSERT INTO identity.operator_station_grant(installation_id,authority_scope_id,account_id,station_key) VALUES($1,$2,$3,$4)',
        [installation, installation, user.accountId, stations[0]],
      );
      const reduced = new IdentityService(
        new PostgresIdentityStore(db.runtime),
        db.transactions,
        installation,
        installation,
        undefined,
        { list: () => Promise.resolve([]), requireActive: () => Promise.resolve(false) },
      );
      assert.ok(
        (await reduced.lookupAccount(admin, 'catalog.worker'))?.operatorStations.includes(
          stations[0],
        ),
      );
      await reduced.setOperatorStation(admin, {
        accountId: user.accountId,
        station: stations[0],
        enabled: false,
      });
      assert.ok(
        !(await reduced.lookupAccount(admin, 'catalog.worker'))?.operatorStations.includes(
          stations[0],
        ),
      );
    } finally {
      await h.app.stop();
    }
  }));
