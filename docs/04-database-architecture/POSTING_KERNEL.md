---
id: DATA-POST-001
title: Inventory Posting Kernel and Alternatives
phase: 04-database-architecture
status: approved
version: 0.3.0
owners: [data-architect, inventory-domain-owner]
depends_on: [SM-INV-001, SM-CONC-001, APR-005]
last_reviewed: 2026-10-01
approval: APR-006
supersedes: null
---

# Inventory Posting Kernel and Alternatives

## UAT-16 internal conversion extension

The Owner-approved [ADR-0021](../00-governance/adrs/ADR-0021-internal-coil-conversion.md)
adds an Inventory-owned internal instruction for explicitly confirmed opened-coil
remainders. It does not relax ordinary customer Production Order associations.
Migration 0042 preserves historical facts, enforces opening custody, immutable
individual measured sheets, per-coil sequence and deferred fact/Ledger mass
reconciliation. ACT-IPS remains the only quantity poster. Instruction completion,
consumption, sheet/residual/scrap stock, audit and durable outcome share one
transaction. [UAT-16](../uat/UAT-16-COIL-TO-SHEET.md) owns actual verification and
limits; this does not authorize corrections, new role grants or wider disclosure.

Implementation note (2026-10-07): the Owner-authorized SLICE-IPS delivery selects
the application-owned option already recorded by OQ-017. Physical quantity,
locking and persistence decisions are in
[ADR-0015](../00-governance/adrs/ADR-0015-inventory-posting-kernel.md), with
[actual kernel acceptance](../12-implementation-planning/SLICE_IPS_IMPLEMENTATION_STATUS.md).
The architecture-only implementation flag and unfrozen physical choices below
are the historical design snapshot; current scope is APR-020, not a new
business posting workflow or a change to the accepted invariants.

Proposed comparison of posting styles. OQ-017 is **answered**: the
application owns the business command; each posting runs in an explicit
PostgreSQL transaction (lock → validate → write Ledger facts → commit).
PostgreSQL is the data platform (ADR-0007). Stored functions are **not**
the default kernel; they need a later ADR plus spike. No SQL, index
syntax, ORM, or package is frozen here (OQ-018 residual).

`IMPLEMENTATION_AUTHORIZED` remains `false`.

## Required properties (already approved as invariants)

- One authorized posting path and immutable evidence (INV-001)
- On-hand, reserved, and available cannot go negative; active
  reservations cannot exceed free stock under concurrency; at most one
  `ACTIVE` reservation per Inventory Unit (INV-002)
- Availability = on-hand − reservations; a Quality hold applies only in a later approved QC scope (INV-003, OQ-005)
- One unit, one active location, no incompatible destinies (INV-004)
- Correction = new reversing evidence, not delete (INV-005)
- Shipping commands Inventory lifecycle changes; future Quality may do so only if separately authorized. ACT-IPS writes stock (INV-017).
- Procurement orchestrates receipt; Inventory posts quantity (INV-018)
- Retry must not duplicate a posted fact (INV-016)

Factory intake (`2026-09-30`) records Internal Code, Count, Weight, and
Type at one warehouse station. That evidence does not add a writer.
`PostGoodsReceipt` remains the receiving quantity command. Count is not
a second Ledger quantity. A weighbridge or warehouse screen must not
write the Ledger directly. No generic inventory-update command is added.
The current MVP does not require QC acceptance for this receipt or
Quality release before posted stock may be available. As the current-MVP
architecture consequence of INV-003, a valid normal stock-in creates or
increases stock whose resulting Inventory Unit is `AVAILABLE` within the
posting transaction; normal use is eligible after commit. This includes
`PostGoodsReceipt` and
valid good/reusable output and residual stock-in within
`CompleteProductionOperation`. Scrap does not become normal available
stock. Existing posting and downstream guards still apply. This rule does
not define the Coil → Sheet posting command or OQ-015 opening-stock
mechanism; valid stock-in through either later accepted boundary has the
same no-QC-release availability consequence.
An operator's Station completion declaration is also not a posting.
Production quantity remains inside `CompleteProductionOperation`.
The factory has not named `ConsumeUnitPartial` or `ConsumeUnitComplete`.
They stay nested. Residual and scrap quantity, where the accepted
operation applies, are posted once inside that boundary. No second scrap
or residual quantity post is added.
A shipment screen is not a Ledger writer. Any later stock exit stays
with the Inventory Posting Service. The factory has not confirmed a
shipment posting command. None is added here.
A Sales Order change or cancellation screen is not a Ledger writer.
No automatic inventory release or production reversal is added.

Opening stock is not this intake and is not `PostGoodsReceipt`.
`OpeningStockImport` remains an architecture candidate under OQ-015. The
factory has not confirmed that command, a freeze, or a signer. It is not
a second inventory writer. `ACT-IPS` remains the sole stock writer. No
import or migration mechanism is added here.

## Proposed logical facts

| Fact | Writer | Role |
| --- | --- | --- |
| Inventory Ledger row | ACT-IPS | Immutable movement evidence |
| Inventory Balance projection | ACT-IPS | Current quantity; must reconcile to Ledger |
| Inventory Unit state/quantity | ACT-IPS | Lifecycle identity |
| Reservation row | Inventory | Demand claim; not a Ledger substitute |

A Balance row is never independently editable source truth. If Ledger and
Balance disagree, Ledger wins and Balance is rebuilt.
`AVAILABLE` is Inventory Unit lifecycle eligibility, not a second
quantity truth or a substitute for Ledger-derived on-hand and reserved kg.

## Production leftover posting (FIND-G-001 / FIND-G-002)

Exclusive composition lives in
[TRANSACTION_AND_IDEMPOTENCY.md](TRANSACTION_AND_IDEMPOTENCY.md).
`CompleteProductionOperation` is the only production posting boundary
(OQ-003). Residual on-hand and scrap quantity each post **once** via
`ACT-IPS` inside that transaction. `CreateResidualUnit` creates identity
and parent close/split; it is not a second residual quantity. Scrap
quantity is included once in the full actual input consumption stock-out, attributable through immutable Scrap/source facts (ADR-0020). `PostScrapMovement` is that logical accounting responsibility, not an additional subtraction from already consumed input. `ScrapUnit` is unit destiny; later NEW Scrap/abort workflows remain separately scoped.

How those facts are stored at runtime is the recorded OQ-017 style
(application-owned PostgreSQL transaction + locks). Restricted database
functions remain a later ADR + spike, not the default kernel.

## Alternatives for OQ-017 (comparison only)

| Option | Sketch | Strength | Risk |
| --- | --- | --- | --- |
| A. Application-orchestrated transaction | Node.js service writes Ledger and Balance in one application transaction | Fits a small team; easier to test in process | A bypassing writer can corrupt stock if the database is open |
| B. Restricted database functions | Only permission-limited functions may write Ledger/Balance | Stronger kernel if later proven | Not the default (OQ-017). Needs a later ADR + spike. Must not hide business rules in SQL |
| C. Hybrid | Application orchestrates; database enforces non-negative and unique keys | Combines reviewability with kernel checks | Compatible with recorded OQ-017; unique/`ACTIVE` checks stay logical until physical design |

Recorded OQ-017 selects option A as the default posting **style**
(application-owned PostgreSQL transaction). Options B and C are not
silently accepted. Physical SQL, indexes, and stored functions stay
later work. Repeating “Ledger + Balance” does not freeze syntax.

## What a later ADR must prove

- INV-002 holds when two `ActivateReservation` commands race, including
  the one-`ACTIVE`-per-unit slot
- INV-006 holds: operation completion and stock effects commit together
  or not at all
- INV-016 holds: same idempotency key does not create a second posted
  fact
- Shipping and any future Quality capability cannot write Ledger or Balance
- A rejected command writes no Ledger row

That proof is a separately authorized evidence spike, not this draft.

## Open extensions

- Decimal scale, rounding, conversion factors: OQ-001 residual. Coil qty
  UOM is recorded kg (OQ-002).
- Device/weighbridge identity feeding the receipt key: OQ-011 residual
- Opening-stock posting authority: OQ-015 residual
- Packages, ORM product, PostgreSQL version: OQ-018 residual. Database
  product is PostgreSQL (ADR-0007).

## Effective bounded MVP production policy — 2026-10-09

[APR-025](../00-governance/approved-baselines/APR-025-production-scope.md#owner-production-decision--2026-10-09) supersedes only earlier missing production consumption/result/mass-balance/disposition branches. CompleteProductionOperation supports full/partial actual kg; original unconsumed material retains restrictions. Exact consumed = final + new WIP + Residual + Scrap, zero unexplained imbalance, no process loss/rounding. Existing WIP is not double-counted. WIP is not saleable; final readiness follows approved per-order route. Required leftover classification is the actual authenticated, explicitly permitted manager decision, without a new role/second approval chain; none is required for no leftovers. Current atomic owner/IPS/source-fact/audit/idempotency boundary is unchanged; unrelated OQ branches remain open.
