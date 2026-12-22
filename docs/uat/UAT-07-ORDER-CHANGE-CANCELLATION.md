# UAT-07 — Order Change and Cancellation

**Status: BLOCKED; engineering acceptance pending.** Baseline:
`0aec7f7cab3e6e39889bb27f7375630a73ad09e5`. UAT-06 remains blocked.
The Owner accepted the corrective test-maintenance scope only; this does not
constitute acceptance of the missing commercial capability.

Sales supports revision-checked draft registration saves, finalization and
discard of an empty registration. These are not commercial amendment or
cancellation. The commercial change/cancel commands and lifecycle remain
architecture candidates, not implemented procedures. Decline and production
stop decisions do not establish customer-order cancellation authority.

The OQ-007 residual and backlog leave approval authority, confirmed-order
edits, quantity/specification changes, reservation release, effects on allocated
or consumed material and production output, post-start or post-shipment changes,
evidence and reopening unresolved. No automatic reservation release, production
reversal, stock correction or historical-record rewriting may be inferred.
Authorized unfulfilled-remainder closure depends on blocked UAT-06. Independent
draft registration safeguards can be tested without that dependency.

## Verification

Windows Node 24.21.0 with isolated PostgreSQL 18.6: a focused six-case run
passed five existing checks for immutable customer snapshot, same-key replay,
concurrent confirmation, audit rollback and database immutability. The draft
registration case failed on a stale customer-scope expectation (403 instead of
the approved staff-wide Sales access). That assertion was corrected to expect
200; planner denial, concurrent revision conflict, nonempty-discard denial and
empty-discard success remain. Build passed and the affected draft case passed
on isolated PostgreSQL. The initial run's 5/6 is historical, not a full-suite
pass; no unrelated suites were rerun.

Independent engineering/security/database/QA source review found the missing
commercial lifecycle and no established product security/database defect.
Re-review found the revised staff-wide access assertion consistent with the
approved policy and retained negative checks. These reviews did not independently
execute tests; the revised case alone does not prove installation isolation or
order/customer relationship integrity. No frontend changes were made.

Cancellation, post-confirmation amendment, reservation consequences, consumed
material/output protection in those paths, their authorization, isolation, audit,
idempotency, concurrency and rollback cannot be verified until the missing
workflow and factory decisions exist. The only correction was the superseded test
expectation; no production behavior or database policy changed. UAT-07 is not
ready for engineering acceptance or a capability-completion commit.
