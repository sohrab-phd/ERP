---
id: APR-054
title: Formal Owner P4c Reservation UI software acceptance
phase: 12-implementation-planning
status: approved
version: 1.0.0
owners: [project-sponsor]
depends_on: [APR-053, IMPL-P4C-001, IMPL-P4C-ACCEPTANCE-001, PLAN-P4C-IMPLEMENTATION-001, APR-049, APR-051, APR-052, PLAN-DEV-WORKFLOW-001]
last_reviewed: 2026-11-15
approval: Actual Owner OWNER DECISION — P4c SOFTWARE ACCEPTANCE issued in this chat
supersedes: null
---

# Formal P4c Owner software acceptance

The actual Project Owner issued **OWNER DECISION — P4c SOFTWARE ACCEPTANCE**
in this chat on2026-11-15 after reviewing the Owner package, implementation
status, implementation plan and gate reconciliation record. This immutable
record documents that human decision; it grants no further implementation.

**P4c SOFTWARE ACCEPTED BY OWNER — NOT DEPLOYED.**

## Exact accepted revisions and scope

- Product: `ef4314123a7c2501c086a4a0aef5dedf597f3463`.
- Documentation/control closure: `98e610a2fcacab90f3a5695464c191a8706e8598`.
- Authority: [APR-053 D1–D7](APR-053-p4c-reservation-ui-implementation-authorization.md).
  Acceptance is limited to that bounded functionality and its contracts.

The accepted native Persian RTL workspace provides personally authorized,
exact-customer ACT-SALES Reservation discovery/detail, confirmed STOCK demand
context and original selected-Unit availability. Four narrow reads and the fixed
adapter reuse unchanged RequestReservation/ActivateReservation commands. New UI
requests use eligible whole-Unit quantities; activation requires its own informed
confirmation. Exact quantities, current personal authorization, isolation,
stale-response/session protection and encrypted same-intent recovery/interlock
remain mandatory. Sales confirmation and a proposed selection do not reserve stock.

No Warehouse Reservation browsing exception, expanded Sales grants, new business
command, lifecycle/priority policy, schema, migration, index, dependency or other
capability is accepted by this documentation closure.

The [accepted implementation record](../../12-implementation-planning/P4C_IMPLEMENTATION_STATUS.md),
[Owner package](../../12-implementation-planning/P4C_OWNER_ACCEPTANCE_PACKAGE.md),
[plan](../../12-implementation-planning/P4C_IMPLEMENTATION_PLAN.md) and
[implementation gate record](../../12-implementation-planning/P4C_GATE_RECONCILIATION_PROPOSAL.md)
retain the delivered behavior, complete evidence provenance and limits. Before
closure, HEAD was the accepted documentation revision, with a clean working tree.
Both accepted revisions exist; their difference contains only documentation and
the previously authorized one-field canonical gate change. APR-000–053 were
unique and contiguous; APR-054 was unused.

## Accepted verification and independent reviews

| Accepted evidence | Result |
| --- | --- |
| Unit/component | 311 passed |
| Complete real PostgreSQL18.6 | 437 passed; all43registered files, no name filter/exclusion |
| Actual Chromium | 24 passed, including native Sales-to-Reservation/no allocation, Receiving same-intent recovery and Inventory Unit/Lot/Back regressions |
| Independent reviews | Final Engineering/API, Security, Database and QA/UX PASS; no outstanding required, high or critical finding |
| Approved D7 budgets | Each new server read/Reservation command p95≤2000ms/p99≤4000ms; each browser view/complete journey p95≤3000ms/p99≤6000ms; PASS |

Worst observed server-read p95/p99 were62.522/159.246ms; worst Reservation
command453.537ms; complete browser lookup1858.206ms. Per-route, per-profile and
writer comparisons remain in the implementation record rather than pooled into
a broader latency claim. Final D7 contains1545successful server/owner records,
75browser measurements, zero correctness/budget failures and successful cleanup/
restoration. Existing indexes handled the approved profile; no new index is granted.

This was a synthetic local Windows/loopback workload:19HTTP cookie sessions and
one actual Chromium session,100normal/200peak logical lookups including5/10actual
browser journeys, three approximately300s writer windows and30separate history
lookups.20,000synthetic REQUESTED intents across10customers include a10,000-intent
skew and16-Unit case. Global20,002one-kg rows include two pre-existing fixtures.
These facts are not genuine command/audit history. Maximum observed new-read
concurrency was1;20sessions does not mean20simultaneous reads. Warm-cache SQL
plans, small command/browser samples and nearest-rank p99=observed maximum do not
establish factory production capacity, cold-cache/arbitrary-growth behavior or
population-level latency guarantees. Zero Lock waits at50ms sampling does not
exclude sub-sample waits. P4b's relative-writer exception is not a P4c waiver.

Complete evidence, failed/invalid attempts and their corrections remain retained
locally under `artifacts/tests/p4c-implementation/` and
`artifacts/tests/p4c-authorization/`. The first D7 attempt was invalid after a
progress gap/catch-up burst and browser failure; its cause remains UNKNOWN.
The second stopped on a rejected query; expired setup cursor is source-supported
inference because its original400body was not retained. Neither is relabelled PASS.

Source/compiled bindings remain in `source-snapshot.json`: full-suite snapshot A,
expanded-browser snapshot B and final performance snapshot C. Final C source:
`5374644276239041b892ab144ec427213e2f63c3d2fb64e5571cb88797753da7`;
compiled/tool:
`582d8f9a98b23847b277ca0ab2b9e040d9f7b8b31f94b2918fbdfd3e5af15f6b`.
Only four test/tool files differ from full-suite A; B→C is performance-tool-only.
Business and registered PG test sources are unchanged. Focused/historical runs
overlap and are not added to accepted counts. Ignored evidence is not assumed to
be included in a future push. This closure performs documentation/governance/Git
checks only; no completed product, PostgreSQL, Chromium or D7 suite is rerun.

## Explicitly accepted operational limitations

- REQUESTED intents persist and consume request capacity.
- No implemented cancellation, amendment, transfer or expiration is available.
- Rejected activation may leave a blocked request consuming capacity.
- Partial ACTIVE reservations may be incompatible with current whole-Unit Shipping.
- New UI entry is restricted to eligible whole-Unit quantities.
- Observed availability does not guarantee activation.
- No repair, splitting, release, top-up or reassignment capability was delivered.

The Owner acknowledges and accepts these bounded software limitations. They remain
documented for future operational readiness and factory UAT; software acceptance
does not resolve them or authorize a repair/business-policy change.

## One-path local reconciliation and closure controls

The Owner separately issued **OWNER AUTHORIZATION — APR-054 ONE-PATH LOCAL UNLOCK
RECONCILIATION** in this chat. Exactly
`docs/00-governance/approved-baselines/APR-054-p4c-owner-software-acceptance.md`
was added to local `allowedWritePaths` (81→82exact paths). All other unlock fields,
paths,34commands and restrictions remain byte-for-byte unchanged apart from that
single insertion. No wildcard was introduced. The canonical gate stays at APR-053;
no hook, policy or other protected control changes. The unlock remains local/ignored.

Live nonmutating hook probes admitted APR-054 and an existing current-phase
document, denied seven prohibited write targets (including historical APR,
migration, protected controls, business command and package paths), and denied push
and a broadened command. The existing exact documentation commit command retains
its normal confirmation response; the Owner explicitly authorized that local
commit, so no command-list change is required. This path grant enables this
record's creation, not future rewriting of an immutable historical acceptance.

Closure validation passed for11Markdown documents,864local links,171metadata
dependencies and55unique contiguous APR records (000–054). All68accepted source/
compiled snapshot entries still match. Tracked product, tests, dependencies,
migrations, canonical gate/hooks and APR-000–053 have no closure diff. Focused
independent governance/security review PASS, required documentation consistency
finding closed. Working/staged whitespace and documentation-only Git scope are
checked before the local commit. Existing raw evidence is retained without
rewriting its receipts or source/revision bindings.

## Software acceptance is separate from operational authority

P1/P2/P4a/P4b accepted baselines remain intact. P4a's representative pre-0019
migration-wide writer-overhead deployment gate remains **OPEN**. APR-051's P4b
performance exception, retained failures/UNKNOWN cause and APR-052 software
acceptance remain unchanged.

No remote push, deployment, factory pilot, factory UAT, migration/index, product/
business-command modification, new Reservation capability, P4d/P5/P3 or another
implementation slice is authorized. Environment/security, backup/restore,
training, cutover and operational gates remain separate. P4d Shipping discovery/
design is only the next proposed UI capability and requires separate authority.

Only this acceptance record and relevant current documentation are committed
locally. Stop after that documentation-only closure.
