---
id: APR-056
title: Formal Owner P4d Dispatch software acceptance
phase: 12-implementation-planning
status: approved
version: 1.0.0
owners: [project-sponsor]
depends_on: [APR-055, PLAN-P4D-DELIVERY-001, APR-054, APR-051, APR-052, PLAN-DEV-WORKFLOW-001]
last_reviewed: 2026-11-16
approval: Actual Owner OWNER DECISION — P4d SOFTWARE ACCEPTANCE issued in this chat
supersedes: null
---

# Formal P4d Owner software acceptance

The actual Project Owner issued **OWNER DECISION — P4d SOFTWARE ACCEPTANCE**
on 2026-11-16 after reviewing the final delivery report and documented verification.
This immutable record documents that actual human decision exclusively for the
final verified P4d source snapshot within approved APR-055 D1/D2 scope.

**P4d SOFTWARE ACCEPTED; NOT DEPLOYED. Factory UAT / pilot NOT AUTHORIZED.**

## Exact accepted snapshot and scope

Implementation authority: [APR-055](APR-055-p4d-dispatch-ui-implementation-authorization.md),
committed at `2f455a5801922c1cc51824269507f1d9861ce698`, design revision
`90eca1022fd2ed2ff329ff8ad552a5b966edc883`, with the separately approved protected
reconciliation and browser-session one-path amendment. Product commits were not yet
created at the acceptance decision; acceptance binds the file manifest below,
not a fabricated future commit hash. Owner commits preserve this manifest.

Retained snapshot: `artifacts/tests/p4d-implementation/source-snapshot.json`,
SHA-256 `7d2bbbf97213bb0f3de13db93379e52eeb6e8a360cc016a48b5ae8aec9d56260`.
Measured source SHA-256:
`7546e0ee83ee3395d1f7ee8cc3cba65303dd5efdd3600fb22e7e1d724c65e83a`.
Compiled source SHA-256:
`4f2c37dd706211fa1171edfd5dbdd87989f8719c9fc363643a6bc80b1a35562a`.

The accepted native Persian RTL Dispatch workspace provides seven exact-customer
reads, a fixed adapter for eight unchanged Shipping commands, whole-Unit selection
and exact kg/manifest previews, separate informed confirmations, owner-verified
dispatch readback, Shipping-only session recovery and encrypted original-key
recovery with cross-workspace write interlocks. Existing business commands, owner/IPS
atomic bundles, schema/indexes and dependency baseline remain unchanged.
No detach/cancel/unready/unload/reversal, delivery proof or Sales closure is added.
Existing partial-reservation and irreversible workflow limitations remain recorded
in the [single delivery record](../../12-implementation-planning/P4D_DISPATCH_DELIVERY.md).

## Accepted verification and review evidence

| Evidence | Accepted result |
| --- | --- |
| Complete unit gate | 341 PASS; zero failures/skips |
| Complete real PostgreSQL gate | 449 PASS; zero failures/skips |
| Actual Chromium scenarios | 12 PASS; zero console errors |
| Build/static/local CI-equivalent | Required checks PASS |
| APR-055 D2 | Approved synthetic workload, correctness and absolute latency budgets PASS |
| Independent Engineering/API, Database, Security, QA/UX | Final PASS; all reported required implementation findings closed |

Receipts remain locally retained under `artifacts/tests/p4d-implementation/`:
`acceptance.json`/`.log`, `chromium.json`, `performance.json`, `raw-samples.json`,
`sql-plans.json`, `reviews.md`, environment/process receipts and source snapshot.
Previous failed attempts remain retained and are not relabelled PASS.
These ignored artifacts are excluded from commits; a future push does not carry them.
The delivery record preserves results, provenance and limitations.

The focused acceptance-recording check matched all 45 source/document entries and
both verification tools before documentation edits, reproduced source/compiled
measurement hashes, verified controls and consistent retained passing receipts.
No concrete discrepancy required expensive suites to be rerun. The seven mutable
closure documents then changed to record the actual decision; the original receipt
and snapshot remain unchanged historical evidence, including their pre-decision
acceptance-pending fields. The 38 accepted product files remain byte-identical.

## Preserved limitations and authorization boundary

- The initiating cause of the historical PostgreSQL shutdown remains UNKNOWN.
- D2 is synthetic local measurement, not demonstrated factory capacity. Small-sample
  p99, observed maximum HTTP concurrency 2 across 20 workload sessions, warm-cache
  plans and sampled lock observations retain their documented limitations.
- Native Codex tool interception and hosted CI are not claimed verified.
- P4a's migration-wide deployment gate remains OPEN.
- P4b's existing exception remains unchanged.
- P4c remains software accepted under APR-054 and NOT DEPLOYED.

Acceptance is software acceptance only. No push, deployment, factory UAT, factory
data operations, pilot, P5 implementation, schema/index change or deployment-gate
closure is authorized. Environment, backup/restore, personnel/training, cutover
and operational readiness remain separate. P5a Planning/managerial workflow is the
next backlog capability, requiring separate Owner authority. Stop after acceptance
recording and Owner-executed local commits. Codex cannot write `.git`; no agent
staging, commit hash or ready-to-push result is fabricated.

## Owner-authorized one-path recording amendment

The actual Owner separately issued **OWNER AUTHORIZATION — APR-056 EXACT ONE-PATH
UNLOCK AMENDMENT** on 2026-11-16. The verified local unlock had 76 exact paths and
33 shell commands, without this APR path. Only this path was appended to
`allowedWritePaths`, yielding 77 paths and the same 33 commands. Every other field
and pre-existing entry is unchanged; no wildcard, hook, ACL, permission expansion,
command or canonical gate change occurred.

Unlock SHA-256 before:
`2cff3a4c3eaf8250a59d4afc588a758f204ca9d9bfc536105495f5a368ebf88b`;
after:
`7d7f05e0f0b82a1668cafa1c0c17e593c1118317fb65e9fb7b945e25a20dad50`.
The canonical gate remains APR-055, byte-identical SHA-256
`323f999ca27325679bde0c8312bebbf03805462f4980434522de23a8ee5abf4e`.

The live pre-amendment APR-056 write probe returned DENY. After amendment, **166/166
nonmutating admission/denial probes PASS**: all 77 allowed write paths, both shell
event forms for all 33 unchanged commands, and protected controls/historical APRs,
P5/Shipping business-write expansion, migration, dependency, outside-workspace and
prohibited shell negatives. Exact confirmation-requiring commands retain ASK;
an admission probe does not grant human approval to execute them.

Probes used installed `pwsh -NoProfile -File` without an execution-policy override.
An earlier Windows PowerShell invocation was blocked before hook loading; it is
not represented as a hook result. Prior failed/successful evidence is preserved
in `artifacts/tests/p4d-authorization/hook-admission.json`/`.log` and
`gate-reconciliation.json`. Native Codex interception remains unverified.
The local unlock and generated receipts remain ignored and excluded from commits.
This path grant permits this immutable record's creation, not its future rewriting.

## Accepted 38-path product manifest

SHA-256 is over exact working-file bytes, including the previously approved
canonical APR-055 gate reconciliation. Local unlock and all generated evidence
are excluded. This immutable manifest permits later commit traceability without
rewriting this acceptance record.

| Path | SHA-256 |
| --- | --- |
| `.cursor/architecture-gate.json` | `323f999ca27325679bde0c8312bebbf03805462f4980434522de23a8ee5abf4e` |
| `apps/backend/src/composition-root.ts` | `4b7316d656d00539be504765d38b880336092cbc8d2499d78df61f7ef84eed18` |
| `apps/backend/src/infrastructure/postgresql/identity-store.ts` | `29c647f43c3f4a8609550b78ebaf958e2c559959b348d5698b901b256b5729f9` |
| `apps/backend/src/infrastructure/postgresql/inventory-shipping-read-store.ts` | `f1a9502394abcc80712301f1d26cafde2b45dc4e717d95eec9c68fc792dae079` |
| `apps/backend/src/infrastructure/postgresql/sales-store.ts` | `cc5eebcc75d509acd682118c7f66672a9e74d74ce7bf01f2fd8f3effa3de5b8b` |
| `apps/backend/src/infrastructure/postgresql/shipping-read-store.ts` | `062c48589d4c7366e1330e2d7ece5e2b4c2b8c7c8c4a602ba578d8c2cca76773` |
| `apps/backend/src/modules/identity/contracts.ts` | `9f0e3b0916b9547e2fe6ea1d0a0c25e3881e9a94946bb5d6841d200ddf69c33f` |
| `apps/backend/src/modules/identity/service.ts` | `8469a3b88a68e46623edf4cbac762cd949733125843acd5d0d9347acaa9d4fc4` |
| `apps/backend/src/modules/inventory/index.ts` | `3042e895f22b1bdcafbacd5f67edab5111faa23fc3a107426d7b3a8178a0fb48` |
| `apps/backend/src/modules/inventory/shipping-reads.ts` | `26fea3789b7d55038bdc637914f720a0f22bebe1acb69da0e2d91f485fd50768` |
| `apps/backend/src/modules/sales/contracts.ts` | `7e73680526765241868733e6eec6d4dea3cbf098919c03d0a525d45880f63862` |
| `apps/backend/src/modules/sales/sales-service.ts` | `9741b9d5c6d7247ee209c3729824a436acdc05a565cf32180132d655fa36ac17` |
| `apps/backend/src/modules/shipping/browser-reads.ts` | `92a5b8f92dea2ff0a97d443830b54ae7fff901910d0994c001cf32031d8f8fd8` |
| `apps/backend/src/modules/shipping/index.ts` | `f6ff367db4138baebe18a466dc869fe22755537e5010ef7fbb47826d6e8653bd` |
| `apps/backend/src/operator/app.ts` | `137e126c644822d481870cfd5433499756d08560940144727a46cc6fb68dd6ae` |
| `apps/backend/src/operator/index.html` | `4bc4d310d7f4f6293adce40dfbd40457fded51c92bb25b20e8584fccc6880c80` |
| `apps/backend/src/operator/shipping-intent.ts` | `85e6a0930e6ccbecba3aade7705dbc6feefdabd53bf08912a4420a6772b6b22a` |
| `apps/backend/src/operator/shipping.ts` | `a3ddafdb4af2d85b28a1051f55ccc9d2d22de3115d3d095f7d5a879725a86ee4` |
| `apps/backend/src/operator/styles.css` | `c3985af71bd3d986b459330ea3717880b95fc7e83bebb7891172820370c1d20f` |
| `apps/backend/src/transport/browser-http.ts` | `c8e2f86d22751c5aa167035746580309e33a81647827bb761a3d71fad43e9f42` |
| `apps/backend/src/transport/browser-session.ts` | `b4cff6105c12acc700fbb7e078cce5b378590988b3a8eb302e1f99060e65a4da` |
| `apps/backend/src/transport/shipping-browser-http.ts` | `c288d41062a0ae6ae30a23baa2debd5719dff926f3e9c9158b72e09229d7ede3` |
| `apps/backend/src/transport/shipping-cursors.ts` | `806768566cb95ecc89d6d5e65b47e7720734ae7f7a513b6a191510310553125a` |
| `apps/backend/tests/integration/shipping-browser-recovery.test.ts` | `46c2de306c0ad7abacba1d9854d6c13f3650fea22ad50e57b57e8c2d56ef43c1` |
| `apps/backend/tests/integration/shipping-browser.test.ts` | `98b33e4dbde321748cf69946f29127d38c813fe142d39a371bace9ac7af9b93a` |
| `apps/backend/tests/integration/shipping-reads.test.ts` | `7ab413bb0f2996c792edfb372d599edfdc8625854284d9ad61216fcc14f261f4` |
| `apps/backend/tests/support/p4d-browser-fixture.ts` | `e7f04f5f02f9d0e4c533e6c9212d4f95fc68a4e22888e3a809d211855e8f5755` |
| `apps/backend/tests/support/shipping-browser-harness.ts` | `9e2b34b7efb988e3fa1bec3664eb8e66de239c50c7170700568978f84610f9be` |
| `apps/backend/tests/unit/operator-lifecycle.test.ts` | `a6fdbca59cfd77c2e835cf3d2e9c015c112c584bdf89ccf69b2b19a876ad1f20` |
| `apps/backend/tests/unit/shipping-cursors.test.ts` | `f24e2aac53972bf1fe0d438b2bd7cf903aac824ad41e55e6b1d21a2b98dec6a0` |
| `apps/backend/tests/unit/shipping-intent.test.ts` | `e671c788dd792882d34fcead4fed456fc1b447da47e980c07a3d5c88c0bd01d9` |
| `apps/backend/tests/unit/shipping-reads.test.ts` | `ee36f02e5688724c0cfe831861110f531c7bdcfd16e68193af1e2aa64a2cea4f` |
| `apps/backend/tests/unit/shipping-ui.test.ts` | `1e3bd4708d007b4f491a22f90d6e5cb1ba0f975a62ac08aea7d9f7d3fdc879b3` |
| `tools/build/check-boundaries.mjs` | `46807727b5264cc9cf9b3ff9b002ddbb31dc5efb6c719c54e9b3916e73dc20fa` |
| `tools/test/p4d-chromium.mjs` | `0247a38c2ddf8e8b397c0dbccc6847a669427912713834054cc74fcee859430a` |
| `tools/test/p4d-performance.mjs` | `aa075be1863e07589c0c1f26d16fba2365050791d471aed33c40b6eeafb23b0b` |
| `tools/test/run-integration.mjs` | `91ddd6d9c1c84c681546f6d1c290525fe8655e54dec39dcef38157dd854d305f` |
| `tools/test/run-unit.mjs` | `31ab82d8745e5a4b4b5cc8163d45ff0d84bdaf534ea654bd0766fffa91b2697e` |
