---
id: ADR-0021
title: Internal conversion of confirmed opened coils
status: accepted
date: 2026-12-28
owners: [chief-solution-architect]
decision_authority: explicit Owner bounded UAT-16 architecture and forward-schema authorization
---

# ADR-0021 — Internal conversion of confirmed opened coils

Status: Owner-approved bounded architecture; implementation evidence recorded in UAT-16.

The Owner authorizes UAT-16 from baseline
`ef119fb6147e546c0a56ec0262933e165c8187a8`, including necessary forward schema
changes. This supersedes the earlier prohibition on implementing the separate
FACT-03/C-07 warehouse conversion transaction within this bounded scope.

An internal Inventory conversion instruction is separate from ordinary customer
Production Orders. Ordinary Production Orders continue to require their actual
customer, Sales order and item. No synthetic order or customer is introduced.
An explicit opening confirmation must refer to a real issued coil and authorized
customer Production Order. Partial consumption alone never proves physical opening,
and historical opening events must not be inferred or backfilled.

The manager selects a configured station and authorizes conversion of remaining
opened-coil material in production custody. The responsible operator records each
sheet's actual whole-kilogram weight, dimensions and cutting date. Each sheet has
an Inventory UUID and a per-parent sequence that remains unique across conversions.
Aggregate weights are never divided into invented individual measurements.

The operator reports unclassified remainder; the manager explicitly splits it into
reusable residual and scrap, with no automatic classification or tolerance. Posting
must preserve exact mass balance through ACT-IPS, within the same transaction as
immutable source evidence, instruction completion, audit and durable outcome.
Opened material remains unavailable for ordinary rolled-coil stock allocation.
Warehouse conversion sheets become ordinary available warehouse inventory.

Existing personal ACT-PLAN/ACT-OP authorization, station responsibility and task
execution safeguards apply. This authorization introduces no role grant and no
Warehouse disclosure-whitelist expansion. Internal conversion genealogy must
preserve the actual source and permitted associations without fabricating a new
customer association. Shared source facts never permit cross-customer disclosure.

The factory order-code decision, accepted-report and post-posting correction
procedures, physical handling, scheduling and unspecified cancellation procedures
remain open. Implementation and actual verification belong in
[UAT-16](../../uat/UAT-16-COIL-TO-SHEET.md). This decision does not authorize
deployment, development reset, manual UAT restart, commit or push.
