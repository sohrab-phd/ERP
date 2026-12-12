import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { IdentityError } from '../../src/modules/identity/index.js';
import { withDatabase } from '../support/database-fixture.js';
import { browserHarness, browserTestPassword } from '../support/browser-harness.js';
import { installation } from '../support/receipt-harness.js';

const denied = (kind: string) => (error: unknown) =>
  error instanceof IdentityError && error.kind === kind;
void test('single role assignment, concurrent conflict and atomic role replacement', () =>
  withDatabase(async (db) => {
    const h = await browserHarness(db);
    try {
      const admin = (await h.app.identity.login('receipt.act-sec', browserTestPassword)).token;
      const account = await h.app.identity.createAccount(admin, {
        username: 'single.role',
        displayName: 'کارمند',
        password: 'abcdef',
      });
      assert.deepEqual((await h.app.identity.lookupAccount(admin, 'single.role'))?.grants, []);
      const outcomes = await Promise.allSettled([
        h.app.identity.setGrant(admin, {
          accountId: account.accountId,
          actorRole: 'ACT-WH',
          enabled: true,
        }),
        h.app.identity.setGrant(admin, {
          accountId: account.accountId,
          actorRole: 'ACT-SALES',
          enabled: true,
        }),
      ]);
      assert.equal(outcomes.filter((o) => o.status === 'fulfilled').length, 1);
      assert.equal(
        outcomes.filter((o) => o.status === 'rejected' && denied('conflict')(o.reason)).length,
        1,
      );
      const before = await h.app.identity.lookupAccount(admin, 'single.role');
      const old = before!.grants[0]!.actorRole;
      const next = old === 'ACT-WH' ? 'ACT-SALES' : 'ACT-WH';
      const oldSession = (await h.app.identity.login('single.role', 'abcdef')).token;
      await assert.rejects(
        h.app.identity.setGrant(admin, {
          accountId: account.accountId,
          actorRole: next,
          enabled: true,
        }),
        denied('conflict'),
      );
      await h.app.identity.setGrant(admin, {
        accountId: account.accountId,
        actorRole: next,
        enabled: true,
        replaceRole: true,
        expectedRole: old,
      });
      await assert.rejects(h.app.identity.session(oldSession), denied('unauthenticated'));
      const after = await h.app.identity.lookupAccount(admin, 'single.role');
      assert.equal(after?.personId, before?.personId);
      assert.deepEqual(
        after?.grants.map((g) => g.actorRole),
        [next],
      );
      await assert.rejects(
        db.owner.query(
          'INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,$3,$4)',
          [installation, account.accountId, old, ''],
        ),
        (e: unknown) => (e as { code?: string }).code === '23514',
      );
    } finally {
      await h.app.stop();
    }
  }));

void test('operator role revocation clears station access under organizational policy', () =>
  withDatabase(async (db) => {
    const h = await browserHarness(db);
    try {
      const admin = (await h.app.identity.login('receipt.act-sec', browserTestPassword)).token;
      const user = await h.app.identity.createAccount(admin, {
        username: 'operator.scopes',
        displayName: 'کارمند',
        password: 'abcdef',
      });
      await h.app.identity.setGrant(admin, {
        accountId: user.accountId,
        actorRole: 'ACT-OP',
        enabled: true,
      });
      await h.app.identity.setOperatorStation(admin, {
        accountId: user.accountId,
        station: 'PUNCH',
        enabled: true,
      });
      assert.deepEqual(
        (await h.app.identity.lookupAccount(admin, 'operator.scopes'))?.operatorStations,
        ['PUNCH'],
      );
      await h.app.identity.setGrant(admin, {
        accountId: user.accountId,
        actorRole: 'ACT-OP',
        enabled: false,
      });
      const after = await h.app.identity.lookupAccount(admin, 'operator.scopes');
      assert.deepEqual(after?.operatorStations, []);
      assert.equal(after?.grants.length, 0);
    } finally {
      await h.app.stop();
    }
  }));

void test('database rejects simultaneous distinct role inserts', () => withDatabase(async db => {
  const h=await browserHarness(db);
  try {
    const admin=(await h.app.identity.login('receipt.act-sec',browserTestPassword)).token;
    const user=await h.app.identity.createAccount(admin,{username:'database.race',displayName:'کارمند',password:'abcdef'});
    const add=(role:string)=>db.owner.query('INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,$3,$4)',[installation,user.accountId,role,'']);
    const result=await Promise.allSettled([add('ACT-WH'),add('ACT-SALES')]);
    assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
    assert.equal(result.filter(r=>r.status==='rejected' && (r.reason as {code?:string}).code==='23514').length,1);
    assert.equal((await db.owner.query<{n:number}>('SELECT count(DISTINCT actor_role)::int n FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2',[installation,user.accountId])).rows[0]?.n,1);
    const role = (await db.owner.query<{role:string}>('SELECT actor_role role FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2',[installation,user.accountId])).rows[0]!.role;
    // Reconstruct pre-0035 legacy multiple scopes to exercise the 0034 deletion trigger race.
    await db.owner.query('ALTER TABLE identity.role_grant DROP CONSTRAINT role_grant_staff_organization_check');
    await db.owner.query('INSERT INTO identity.role_grant(installation_id,account_id,authority_scope_id,actor_role,customer_scope) VALUES($1,$2,$1,$3,$4)',[installation,user.accountId,role,'scope-two']);
    const first = await db.owner.connect(), second = await db.owner.connect();
    try {
      await first.query('BEGIN'); await second.query('BEGIN');
      await second.query("SET LOCAL statement_timeout='5s'");
      const pid = (await second.query<{pid:number}>('SELECT pg_backend_pid() pid')).rows[0]!.pid;
      const sql='DELETE FROM identity.role_grant WHERE installation_id=$1 AND account_id=$2 AND customer_scope=$3';
      await first.query(sql,[installation,user.accountId,'']);
      const pending=second.query(sql,[installation,user.accountId,'scope-two']);
      let blocked=false;
      for(let attempt=0;attempt<100;attempt++) {
        blocked=(await db.owner.query<{blocked:boolean}>('SELECT cardinality(pg_blocking_pids($1))>0 blocked',[pid])).rows[0]!.blocked;
        if(blocked) break;
        await new Promise(resolve=>setTimeout(resolve,10));
      }
      assert.equal(blocked,true,'second deletion must wait on the first transaction');
      await first.query('COMMIT'); await pending; await second.query('COMMIT');
    } finally { await first.query('ROLLBACK'); await second.query('ROLLBACK'); first.release(); second.release(); }
    assert.equal((await db.owner.query<{role:string|null}>('SELECT assigned_role role FROM identity.account WHERE installation_id=$1 AND account_id=$2',[installation,user.accountId])).rows[0]?.role,null);
  } finally { await h.app.stop(); }
}));
