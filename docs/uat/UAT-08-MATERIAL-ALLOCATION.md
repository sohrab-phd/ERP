# UAT-08 — Material Allocation

**Status: BLOCKED; engineering acceptance pending.** Baseline
`a5b57ed3f76e137b235ddf01cf4e4166a62e82b7`. UAT-06 and UAT-07 remain blocked.
The Owner accepted the partial verification evidence and test-maintenance scope
only; this does not constitute UAT-08 or complete security acceptance.
Reservation installation isolation beyond the eligibility guard remains unproven
here and is carried forward to UAT-23 for verification.

Sales STOCK reservation and Planning MAKE allocation are distinct workflows.
Reservation activation posts a reserved-quantity effect through Inventory;
Planning allocates eligible available Units and issues material without posting
physical consumption. Production completion posts actual consumption through
Inventory. One Unit cannot have competing active reservation claims. Release of
unissued allocation is supported; do not infer cancellation-triggered release.

## Executed evidence

Follow-up isolated PostgreSQL 18.6 verification passed the new focused case for
explicit `admission-denied` on five operator allocation commands, unchanged
allocation/Unit/Balance/Ledger and production-fact snapshots, planned and
assigned release, partial and full assignment, and rejection of release after
issue. Balance and Ledger checks across these operations show no physical
consumption. A two-installation case passed: foreign material assignment was
rejected with `GUARD_ACTOR`, and foreign material reservation with
`GUARD_INVARIANT`, without Ledger effect or allocation transition. The reservation
case uses a Unit not selected in the local assessment; that earlier relationship
guard does not independently prove the installation boundary after eligibility.
Initial isolation attempts used incorrect expected guard families; the corrected
targeted rerun passed. Build passed. Independent review of the state test found
no blocking issue; it did not execute tests independently.

Pinned Windows Node 24.21.0, isolated PostgreSQL 18.6: 12 targeted existing
integration cases passed (`tools/test/uat08-allocation-targeted.mjs`). They cover
allocation consumption bounds and retained identity, overlapping issues,
reservation-versus-issue contention, forged contexts and production HTTP resource
boundaries, request/activation quantity semantics and replay, invalid demand/item
relationships, aggregate kg limits, concurrent requests, no stealing, and audit
failure rollback. A separate existing operator/production case passed
(`tools/test/uat08-operator-targeted.mjs`), including an assertion that an
operator's allocation attempt did not complete and production traceability/replay.
That assertion does not establish the precise denial for every allocation command.
No full suite or development business data was used.

Independent engineering/security/database/QA source review identified no
confirmed security or database defect in the reviewed paths; it did not execute
tests. It found assignment checks availability and kg, while automatic dimension
or grade compatibility is not established. Existing design documentation identifies
human selection and does not claim complete specification matching. Factory-approved
compatibility and substitution rules need clarification before such matching can
be asserted or implemented. No production defects were corrected or policies changed.

Foreign material assignment is denied across installations; reservation isolation
past the eligibility guard and other foreign-resource relationships remain
unproven. Complete material-specification compatibility and every partial/full
allocation state combination were not established. UAT-07
change/cancellation effects on reservation, allocation, consumed material and
outputs, and UAT-06 unfulfilled-remainder consequences remain blocked by their
missing policy-dependent lifecycles. Exact release and substitution policies must
not be invented. Outstanding proof and decisions prevent UAT-08 PASS or full
capability acceptance. An evidence-only checkpoint may be considered separately
after review, preserving these limitations; it does not accept UAT-08.
