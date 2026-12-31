---
id: REPO-DEP-001
title: Dependency and Import Rules
phase: 09-repository-documentation
status: approved
version: 0.5.0
owners: [solution-architect]
depends_on: [APR-050, APR-048, APR-042, APP-MOD-001, REPO-LAY-001, DATA-TX-001, APR-010, APR-011]
last_reviewed: 2026-11-08
approval: APR-011 historical rules; APR-042 bounded I2 owner-port reconciliation
supersedes: null
---

# Dependency and Import Rules

## UAT-17 historical test-runtime exception

The Owner authorizes one test-only boundary-checker exception for the verified
per-run runtime loader in `apps/backend/tests/support/historical-owners.ts`.
The exception binds the exact fixture and loader expression to its reviewed
source; a changed fixture must fail the check until separately reviewed. It
does not authorize other dynamic imports, private module imports, production
exceptions or directory-wide exclusions. The historical runtime remains a test
fixture; it does not change current command or Inventory posting authorization.
Verification and acceptance status are recorded in [UAT-17](../uat/UAT-17-FINAL-WEIGHING.md).

## Bounded P4b owner read composition — APR-050

[APR-050](../00-governance/approved-baselines/APR-050-p4b-sales-ui-implementation-authorization.md)
adds public Identity/Sales/Inventory read ports wired in composition. Identity
mints a private branded Sales reader and bounded current-grant checks; Sales owns
order/assessment facts and roster labels; Inventory owns candidate eligibility
and exact source validation. Domain/transport import public indexes, not another
module's private store or source implementation.

The roster deliberately uses a read-only Identity account/session/grant EXISTS
predicate inside the Sales adapter. This narrow composed SELECT restricts scope
before labels, LIMIT and lookahead, without fetching unbounded grants or trimming
broad pages in memory. It is not described as no cross-owner SQL: that Identity
predicate must stay consistent with accepted Identity session/grant semantics.
Identity validates the private principal; it never becomes a browser DTO. There
are no cross-owner writes, views/migrations, grant-policy changes or generic query API.

Inventory candidates reuse the SELECT-only Inventory discovery adapter and shared
exact evidence verifier through a separate admitted Sales port. WH policy is
unchanged; command availability is not called per row. Owner/IPS writer guards
remain intact. [Actual implementation/review evidence](../12-implementation-planning/P4B_IMPLEMENTATION_STATUS.md).

## Bounded P4a Inventory read adapter — APR-048

The [authorized P4a](../00-governance/approved-baselines/APR-048-p4a-inventory-visibility-implementation-authorization.md)
Inventory public read port is composed with one `inventory-discovery-store.ts`
SELECT-only adapter. Only composition imports that adapter in production; domain
and transport import Inventory's public index. The boundary checker permits its
read-only SQL for Inventory-owned stock/origin/claim/issue evidence while preserving
all existing sole-writer rules. No private Procurement/Production reads, direct
stock writes, generic proxy or frontend dependency is admitted. Native browser
code calls only three closed owner read routes; UI visibility is not authorization.

## Current bounded receiving dependency — APR-042

[Owner-authorized I2 implementation](../00-governance/approved-baselines/APR-042-i2-implementation-authorization.md)
uses existing Procurement, Inventory, Identity/envelope and Genealogy public ports.
Composition injects Procurement immutable source reads into the Inventory intake
owner and Inventory identity/typed-origin reads into authorized projections. No
cross-module private import, stock writer or nested command is introduced.

The [static boundary checker](../../tools/build/check-boundaries.mjs) restricts
new receiving source SQL to its Procurement adapter and new origin SQL to its
Inventory adapter; the only legacy receipt SQL exception is a SELECT-only code
conflict check in the Procurement receiving adapter. Existing Ledger/Balance/Unit
write ownership checks remain intact. Restricted source-claim trigger and read-only
Inventory stock-link predicate follow the accepted I2 design in additive0018.

Historical pre-implementation/OQ statements below are not the effective work gate;
[CURRENT_PHASE](../00-governance/CURRENT_PHASE.md) and APR-042 control authority.
This update grants no broader framework/module/dependency or later-slice authority.

Allowed later import direction. This does not choose TypeScript path
aliases, a bundler, or a package manager (OQ-018).

`IMPLEMENTATION_AUTHORIZED` remains `false`.

## Standing rules

1. A module may command Inventory Posting. It may not import Ledger,
   Balance, or unit-quantity writers except `mod-inventory-posting`.
2. `mod-integration` may import command types and submit commands. It
   may not import another module’s tables.
3. `mod-reporting` may read published snapshots. It may not write
   source facts.
4. `ui-operator` may call the command/query envelope. It is not a
   trust boundary (INV-015).
5. A later test tree may import modules. It may not introduce Jest or
   Playwright as decided (OQ-018).
6. An unanswered policy import (UOM tables, named actor) must compile
   as `GUARD_OPEN_POLICY` at the command layer, not as a guessed
   constant in a shared package.
7. DATA-TX-001 bundles must not be split across modules or hosts
   (QA-SCN-BUNDLE).
8. `host-worker` retries the same `idempotency_key`. Worker process
   identity is not the commander (SV-009).
9. No module exposes `EditGenealogy`, `AdjustBalance`, or MVP
   `PortalPlaceOrder`.

## Forbidden later imports

| From | Must not import |
| --- | --- |
| Quality, Shipping, Sales, Procurement, Production | Inventory table internals |
| Adapter host | ORM models of orders, inspections, Ledger |
| Worker | A second posting API besides commands |
| Portal (if later) | `PortalPlaceOrder` in MVP |
| Finance-Lite | Legal GL as a write owner (ASM-010) |
| Any host or UI | A Balance-only or Genealogy-edit API |

## Must not decide here

- npm, pnpm, yarn
- NestJS modules or Nx library tags
- Barrel-file product conventions
