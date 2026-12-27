import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { bindCommand } from '@navard/shared-kernel';
import { withDatabase } from '../support/database-fixture.js';
import {
  mesAccounts,
  mesBrowserHarness,
  mesFacts,
  mesInventory,
} from '../support/mes-browser-harness.js';
import { productionCommand } from '../support/production-harness.js';
import { completed } from '../support/receipt-harness.js';
import {
  planningObject,
  planningResponse,
  planningRows,
} from '../support/production-planning-browser-harness.js';

void test('manager decisions bind to the exact blocked report, preserve replay and serialize concurrent resolution', async () =>
  withDatabase(async (db) => {
    const h = await mesBrowserHarness(db);
    try {
      const f = await h.released();
      const op = f.operations[0]!;
      const account = await db.owner.query<{ account_id: string }>(
        'SELECT account_id FROM identity.account WHERE installation_id=$1 AND username=$2',
        [h.actor.installationId, 'sales.' + mesAccounts[0]],
      );
      completed(
        await h.run(
          productionCommand('SetStationResponsibility', randomUUID(), {
            station: op.station,
            operatorAccountId: account.rows[0]!.account_id,
            expectedAssignmentId: null,
          }),
        ),
        'accepted',
      );
      const operator = await h.app.identity.context(
        h.people.tokens.get(mesAccounts[0])!,
        'ACT-OP',
        h.people.customerId,
      );
      const block = async (reason: string) => {
        completed(
          await h.run(
            productionCommand('BlockStationInstruction', op.id, {
              revision: 1,
              reasonCode: 'OTHER',
              reason,
            }),
            operator,
          ),
          'accepted',
        );
        const event = await db.owner.query<{ id: string }>(
          "SELECT event_no::text AS id FROM production.station_event WHERE operation_id=$1 AND kind='BLOCKED' ORDER BY event_no DESC LIMIT 1",
          [op.id],
        );
        return event.rows[0]!.id;
      };
      const initialInstruction = (
        await db.owner.query<{ instruction: Record<string, never> }>(
          'SELECT instruction FROM production.station_instruction WHERE operation_id=$1 AND revision=1',
          [op.id],
        )
      ).rows[0]!.instruction;
      const snapshot = async () => ({
        order: (
          await db.owner.query('SELECT record FROM production.production_order WHERE order_id=$1', [
            f.orderId,
          ])
        ).rows,
        operation: (
          await db.owner.query('SELECT record FROM production.operation WHERE operation_id=$1', [
            op.id,
          ])
        ).rows,
        instructions: (
          await db.owner.query(
            'SELECT revision,instruction FROM production.station_instruction WHERE operation_id=$1 ORDER BY revision',
            [op.id],
          )
        ).rows,
        events: (
          await db.owner.query(
            'SELECT event_no,kind,data FROM production.station_event WHERE operation_id=$1 ORDER BY event_no',
            [op.id],
          )
        ).rows,
        material: await mesInventory(db, f.source.unitId),
        facts: await mesFacts(db, f.orderId),
        genealogy: (
          await db.owner.query(
            'SELECT * FROM inventory.production_origin WHERE production_order_id=$1 ORDER BY unit_id',
            [f.orderId],
          )
        ).rows,
      });
      const a = await block('First report');
      const resolveA = productionCommand('ResolveStationInstruction', op.id, {
        revision: 1,
        reason: 'Reviewed first report',
        expectedBlockedEventId: a,
      });
      const oldResolution = productionCommand('ResolveStationInstruction', op.id, {
        revision: 1,
        reason: 'Prepared for first report',
        expectedBlockedEventId: a,
      });
      const oldCorrection = productionCommand('SetStationInstruction', op.id, {
        expectedRevision: 1,
        expectedBlockedEventId: a,
        instruction: { ...initialInstruction, description: 'Prepared for first report' },
      });
      const sameKey = await Promise.all([h.run(resolveA), h.run(resolveA)]);
      const sameKeyResults = sameKey.map((result) => completed(result, 'accepted'));
      assert.equal(sameKeyResults.filter((result) => result.replayed).length, 1);
      assert.equal(sameKeyResults[0]!.executionId, sameKeyResults[1]!.executionId);
      const accepted = sameKeyResults[0]!;
      completed(
        await h.run(
          productionCommand('ResolveStationInstruction', op.id, {
            revision: 1,
            reason: 'Already resolved',
            expectedBlockedEventId: a,
          }),
        ),
        'rejected',
        'GUARD_CONFLICT',
      );
      // Reconstruct a pre-change accepted outcome with the historical payload shape.
      // This exercises real admission, binding and durable replay against a stored outcome.
      const legacy = productionCommand('ResolveStationInstruction', op.id, {
        revision: 1,
        reason: 'Reviewed first report',
      });
      const planner = await h.app.identity.context(
        h.people.tokens.get('plan')!,
        'ACT-PLAN',
        h.people.customerId,
      );
      const binding = bindCommand(legacy, planner);
      const legacyAudit = randomUUID(),
        legacyExecution = randomUUID();
      await db.owner.query(
        `INSERT INTO kernel.audit_event
        (event_id,execution_id,event_kind,installation_id,authority_scope_id,idempotency_key,principal_issuer,principal_subject,actor_role,command,command_version,request_id,occurred_at,fact_identity,customer_scope,safe_details)
        SELECT $1,$2,event_kind,installation_id,authority_scope_id,$3,principal_issuer,principal_subject,actor_role,command,command_version,request_id,occurred_at,fact_identity,customer_scope,safe_details
        FROM kernel.audit_event WHERE idempotency_key=$4 AND event_kind='AUD-CMD-ACCEPTED'`,
        [legacyAudit, legacyExecution, legacy.idempotency_key, resolveA.idempotency_key],
      );
      await db.owner.query(
        `INSERT INTO kernel.command_outcome
        (installation_id,authority_scope_id,idempotency_key,execution_id,principal_issuer,principal_subject,command,command_version,target_kind,target_id,canonicalization_version,canonical_bytes,payload_sha256,result_schema_version,outcome_kind,family,open_item,result,decision_audit_kind,first_request_id,completed_at,original_audit_id)
        SELECT installation_id,authority_scope_id,$1::uuid,$2,principal_issuer,principal_subject,command,command_version,target_kind,target_id,canonicalization_version,$3,$4,result_schema_version,outcome_kind,family,open_item,jsonb_set(result,'{idempotency_key}',to_jsonb(($1::uuid)::text)),decision_audit_kind,first_request_id,completed_at,$5
        FROM kernel.command_outcome WHERE idempotency_key=$6`,
        [
          legacy.idempotency_key,
          legacyExecution,
          Buffer.from(binding.canonicalBytes),
          binding.payloadSha256,
          legacyAudit,
          resolveA.idempotency_key,
        ],
      );
      const b = await block('Second report');
      assert.notEqual(a, b);
      const manager = h.client();
      await manager.login();
      const planning = await planningResponse(
        await manager.call(
          '/production/v1/orders/detail',
          { productionOrderId: f.orderId },
          h.people.customerId,
        ),
      );
      const shown = planningRows(planning.operations).find((row) => row.id === op.id)!;
      assert.equal(shown.blockedEventId, b);
      assert.equal(
        planningObject(planningObject(shown.blockedReport).data).reason,
        'Second report',
      );
      const before = await snapshot();
      const staleRejection = completed(await h.run(oldResolution), 'rejected', 'GUARD_CONFLICT');
      const rejectedReplay = completed(await h.run(oldResolution), 'rejected', 'GUARD_CONFLICT');
      assert.equal(rejectedReplay.replayed, true);
      assert.equal(rejectedReplay.executionId, staleRejection.executionId);
      const staleAudit = await db.owner.query<{
        event_kind: string;
        family: string;
        principal_subject: string;
      }>(
        `SELECT a.event_kind,a.family,a.principal_subject FROM kernel.command_outcome o
         JOIN kernel.audit_event a ON a.event_id=o.original_audit_id
         WHERE o.idempotency_key=$1`,
        [oldResolution.idempotency_key],
      );
      assert.equal(staleAudit.rows[0]?.event_kind, 'AUD-CMD-REJECTED');
      assert.equal(staleAudit.rows[0]?.family, 'GUARD_CONFLICT');
      assert.ok(staleAudit.rows[0]?.principal_subject);
      completed(await h.run(oldCorrection), 'rejected', 'GUARD_CONFLICT');
      completed(
        await h.run(
          productionCommand('SetStationInstruction', op.id, {
            expectedRevision: 1,
            instruction: initialInstruction,
          }),
        ),
        'rejected',
        'GUARD_CONFLICT',
      );
      completed(
        await h.run(
          productionCommand('ResolveStationInstruction', op.id, {
            revision: 1,
            reason: 'Missing precondition',
          }),
        ),
        'rejected',
        'GUARD_CONFLICT',
      );
      assert.deepEqual(await snapshot(), before);
      const replay = completed(await h.run(resolveA), 'accepted');
      assert.equal(replay.replayed, true);
      assert.equal(replay.executionId, accepted.executionId);
      const legacyReplay = completed(await h.run(legacy), 'accepted');
      assert.equal(legacyReplay.replayed, true);
      assert.equal(legacyReplay.executionId, legacyExecution);
      assert.deepEqual(await snapshot(), before);
      const resolveB = () =>
        productionCommand('ResolveStationInstruction', op.id, {
          revision: 1,
          reason: 'Reviewed second report',
          expectedBlockedEventId: b,
        });
      const raced = await Promise.all([h.run(resolveB()), h.run(resolveB())]);
      assert.equal(
        raced.filter((r) => r.status === 'completed' && r.result.outcome === 'accepted').length,
        1,
      );
      assert.equal(
        raced.filter(
          (r) =>
            r.status === 'completed' &&
            r.result.outcome === 'rejected' &&
            r.result.family === 'GUARD_CONFLICT',
        ).length,
        1,
      );
      const c = await block('Third report');
      const correction = productionCommand('SetStationInstruction', op.id, {
        expectedRevision: 1,
        expectedBlockedEventId: c,
        instruction: { ...initialInstruction, description: 'Reviewed correction' },
      });
      const correctionAccepted = completed(await h.run(correction), 'accepted');
      const correctionReplay = completed(await h.run(correction), 'accepted');
      assert.equal(correctionReplay.replayed, true);
      assert.equal(correctionReplay.executionId, correctionAccepted.executionId);
      const revision = await db.owner.query<{ revision: number }>(
        'SELECT max(revision)::int AS revision FROM production.station_instruction WHERE operation_id=$1',
        [op.id],
      );
      assert.equal(revision.rows[0]!.revision, 2);
      const crossRace = await Promise.all([
        h.run(
          productionCommand('ResolveStationInstruction', op.id, {
            revision: 2,
            expectedBlockedEventId: c,
            reason: 'Resolved after correction',
          }),
        ),
        h.run(
          productionCommand('SetStationInstruction', op.id, {
            expectedRevision: 2,
            expectedBlockedEventId: c,
            instruction: { ...initialInstruction, description: 'Concurrent correction' },
          }),
        ),
      ]);
      assert.equal(
        crossRace.filter((r) => r.status === 'completed' && r.result.outcome === 'accepted').length,
        1,
      );
      assert.equal(
        crossRace.filter(
          (r) =>
            r.status === 'completed' &&
            r.result.outcome === 'rejected' &&
            r.result.family === 'GUARD_CONFLICT',
        ).length,
        1,
      );
    } finally {
      await h.close();
    }
  }));
