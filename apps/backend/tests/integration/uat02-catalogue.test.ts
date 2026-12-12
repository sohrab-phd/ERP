import assert from 'node:assert/strict';
import test from 'node:test';
import { withDatabase } from '../support/database-fixture.js';
import {
  completed,
  guard,
  inboundHarness,
  inboundPeople,
  optionCommand,
} from '../support/inbound-harness.js';

void test('master data catalogue roles create, select, validate and reject unauthorized access', async () => {
  await withDatabase(async (db) => {
    const people = await inboundPeople(db);
    const h = inboundHarness(db, people.identity);
    const roles = [people.proc, people.wh];
    for (const [index, role] of roles.entries()) {
      for (const kind of ['MATERIAL_TYPE', 'QUALITY_GRADE', 'COLOR']) {
        const label = `UAT-02 ${kind} ${index}`;
        const command = optionCommand(kind, label);
        completed(await h.run(command, await role.actor()), 'accepted');
        const result = (await h.query(
          'ListInboundCatalogueOptions',
          { catalogue: kind, exactLabel: label },
          await roles[1 - index]!.actor(),
        )) as { items: { optionId: string; label: string }[] };
        assert.deepEqual(
          result.items.map((item) => [item.optionId, item.label]),
          [[command.target.id, label]],
        );
        completed(
          await h.run(optionCommand(kind, label), await role.actor()),
          'rejected',
          'GUARD_IDEMPOTENT_DUP',
        );
      }
    }
    for (const label of ['', ' ', '\n', 'x'.repeat(129)]) {
      completed(
        await h.run(optionCommand('COLOR', label), await people.proc.actor()),
        'rejected',
        'GUARD_INVARIANT',
      );
    }
    const customer = await people.person('ACT-CUST');
    for (const person of [people.sec, customer]) {
      assert.equal((await h.run(optionCommand(), await person.actor())).status, 'admission-denied');
      await assert.rejects(
        h.query('ListInboundCatalogueOptions', { catalogue: 'COLOR' }, await person.actor()),
        guard('GUARD_ACTOR'),
      );
    }
  });
});
