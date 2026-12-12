---
id: SEC-ISO-001
title: Customer Isolation Policy
phase: 06-security-rbac-audit
status: in_review
version: 0.6.0
owners: [security-architect]
depends_on: [APR-050, APR-049, APR-048, SEC-RBAC-001, APP-QRY-001, APP-ENV-001, APR-007, APR-008]
last_reviewed: 2026-11-08
approval: null
supersedes: null
---

# Customer Isolation Policy

## MAN-01.06C Owner staff-only policy

Internal personnel use one organizational human role. Sales, planning, shipping
and finance may perform that role's approved actions across factory customers;
procurement and warehouse retain factory-wide responsibilities. Customer remains
an operational resource relationship and request context, not a manually granted
staff entitlement. Installation isolation and authoritative order/material/customer
relationships remain mandatory. ACT-OP additionally requires a permitted station
and valid dispatched operation/state; this grants no allocation or planning action.
ACT-SEC remains persistently restricted to administration and read-only supervision.
External customer accounts are outside the current product scope and existing
records must not be silently deleted. Earlier exact-customer staff-grant policy
below is historical where expressly superseded by this amendment.

## MAN-01-FR-001 organizational supervision — 2026-12-10

The explicit Owner-approved Application Administrator extension admits current
personal organizational ACT-SEC to seventeen closed supervision projections and
the existing forward/backward genealogy read model through `/administration/trace`.
This is a bounded read-only disclosure exception to the earlier exact-customer
grant policy, not a wildcard or synthetic operational role. Installation and
authority scopes remain server-derived; genealogy requires an explicit customer
context and preserves source-owner filtering, limits, missing/foreign nondisclosure
and fresh authorization after snapshot release. No customer grants are fabricated.
Existing customer/operational transport policies remain unchanged. ACT-SEC account
business commands are denied even with an additional operational grant or after
removing its administrative role. See [permissions](ROLE_PERMISSION_MATRIX.md#man-01-fr-001-application-administrator-extension--2026-12-10)
and [actual verification](../uat/manual/MAN-01-FR-001-ADMINISTRATOR-PORTAL.md).

## Bounded Sales browser disclosure — APR-050

[APR-050](../00-governance/approved-baselines/APR-050-p4b-sales-ui-implementation-authorization.md)
authorizes exact-customer Sales browser reads and the existing command adapter;
it does not broaden P4a's WH exception or organizational invoice-evidence policy.
Bootstrap exposes a bounded capability marker, not a full customer/grant array.
Roster is current exact grants intersected with configured Sales references,
scoped before names/order/pagination, without an invented org Sales context.

Every other Sales route requires one exact current customer selector. SQL scopes
installation/authority/customer before lookup, predicates and lookahead. Foreign
and missing objects are nondisclosing. Short RR snapshots release connections
before fresh session/account/customer checks. Roster reauthorizes every returned
and lookahead customer's grant; another surviving grant is insufficient.
Revocation/expiry takes precedence over materialized data and private errors.

Inventory-owned order/item candidate reads expose only unitId, internalCode,
kind, AVAILABLE state and exact availableKg from eligible organization or
same-customer stock. No ownership key, Lot/location/origin detail, commercial,
competitor or production reference, or reservation total. Legacy/I2 code text
has no established confidentiality-safe provenance; production has none. Codes
are null and exact code filters cannot probe private values. Ledger/Balance/claim/
issue disagreement fails closed; no allocation or changed command-time authority.

Browser actor/customer/view generations guard late results and denials. Focus/
pageshow revalidates the selected customer because an unchanged Sales marker does
not prove that particular grant. Encrypted exact-context recovery never moves
across customers/roles; one unresolved PROC/WH/Sales write blocks every new write
in its tab. Closing recovery is not cancellation. [Delivery/evidence](../12-implementation-planning/P4B_IMPLEMENTATION_STATUS.md).

## P4a Inventory-only organizational Warehouse exception — APR-048

[APR-048](../00-governance/approved-baselines/APR-048-p4a-inventory-visibility-implementation-authorization.md)
explicitly authorizes current personally authenticated organizational ACT-WH to
read ONLY the [P4a Inventory whitelist](../12-implementation-planning/P4A_INVENTORY_READ_CONTRACT_DESIGN.md)
within trusted installation=authority across legacy/I2/production, including
customer-owned/allocated/reserved/packed/issued stock. Five current states and
zero-stock historical CONSUMED/SHIPPED detail/Lot association are permitted.
This narrowly named exception qualifies the general customer-key stock rule below
only for the three P4a browser read contracts. It grants no customer identity/key,
commercial/demand/reservation ownership or production order/operation/personnel/
source-document access; no other role or customer selector. Keep all stored
customer keys/relationships and unrelated owner-port policies intact. SQL scope
precedes filters/pagination/lookahead/aggregation/enrichment; same404 for missing/
foreign/denied/unsupported Unit/Lot. Fresh session/account/grant validation after
releasing the read snapshot precedes disclosure. No stock writes or generic proxy.
The Owner accepted the bounded P4a software capability at
`6c0fbbbed05eeb81ccf7564b2bbd7cfc7caebf10`. [APR-049 acceptance](../00-governance/approved-baselines/APR-049-p4a-owner-acceptance.md).

APR-008 remains historical structure approval. This live OQ/source reconciliation
is delegated technical work, not human baseline approval.

How INV-015 applies to reads, exports, files, events, and reports.
This is not a multi-tenant product choice. OQ-013 records one legal entity and
principal site; another site requires architecture reopen. OQ-010 records
visibility-only portal MVP, with the approved document whitelist still unresolved.

Implementation authority follows [current scope](../00-governance/CURRENT_PHASE.md)
and the canonical gate/unlock; the earlier locked snapshot is superseded by
the Owner's bounded implementation authorization. Isolation remains mandatory.

## Isolation key

Every query, export, file, `EventNotice`, and `LiveNotice` carrying commercial
or customer-allocated/reserved stock content must present the owning customer
isolation key. A missing key is `GUARD_INVARIANT`, never implicit all-customers
access. Internal roles remain constrained to their permitted customer resources.

Unallocated mill intake is not a customer document: authorized ACT-WH stock
and ACT-SEC audit reads use the recorded installation/single-site authority
scope (OQ-013). This is a narrow organizational-stock rule, not an exception
allowing a customer-wide dump or cross-customer access. Customer actors cannot
use these internal receipt/stock routes. Allocating stock later must apply the
owning demand's customer rule; current manual intake has no customer allocation.

Owner [APR-027](../00-governance/approved-baselines/APR-027-purchasing-evidence-scope.md)
separately authorizes organizational purchasing documentary evidence. Completed
purchase and optional linked sent-proforma records have no customer/order/stock
allocation fields. Current individual ACT-PROC without customer scope may access
only the exact installation/authority records. Customer-bound ACT-PROC, ACT-CUST
and other roles cannot use these internal routes. Descriptive supplier references
do not grant access to supplier master data or associated customer documents.

## Surfaces that must isolate

Owner [APR-028](../00-governance/approved-baselines/APR-028-finance-lite-continuation.md)
authorizes keyed customer-invoice documentary evidence under current personal
organizational ACT-SALES (record/read) or ACT-FIN (read only). Every fact retains
mandatory Sales order and owning customer ID, validated in the exact trusted
installation/authority. This explicit organization-wide evidence permission
does not widen existing Sales customer-scoped workflows or monetary Invoice/
Payment permissions. Customer-scoped grants, ACT-CUST, ACT-SEC without an approved
document role and unrelated roles are denied. No all-customer browse/search,
portal, export or financial state is introduced.

| Surface | Rule |
| --- | --- |
| GetInquiry / GetQuotation / GetSalesOrder | Customer A never sees customer B |
| GetShipment / GetPackage / GetInvoice / GetPayment | Same |
| GetAvailability when scoped to a demand | Demand’s customer only |
| GetLedger / GetUnit when the unit is allocated or reserved | Owning demand's customer; unallocated mill stock is not a customer document and uses recorded single-site organizational scope (OQ-013) |
| TraceForward / TraceBackward | Same customer constraint as the starting fact |
| Exports and printed documents | Same key as the source query |
| `EventNotice` / `LiveNotice` | Subscriber may receive only events for allowed customers |
| Genealogy rebuild | Rebuild does not widen visibility |

## Surfaces that must not exist in MVP

- Portal order write (INV-020)
- Unscoped “all customers” search for ACT-CUST
- Cross-customer recommendation or availability leak through a portal

MVP portal visibility uses Sales-owned authorized read queries with the same
customer isolation key; it is not a new write owner. Exact allowed document list
must be frozen before the portal slice. An unlisted document is denied, not an
implicit all-document grant. No portal ordering/request write is added.

## Site scope

OQ-013 answered one legal entity and one principal site. The configured trusted
organizational scope applies to mill stock and list queries; no second tenant or
site role is invented. A future site expansion reopens architecture explicitly.

## Files and attachments

A file attached to a document inherits that document’s customer key.
A worker that copies or prints the file (`EventNotice` consumer) does
not drop the key.

## Must not decide here

- Row-level-security product or ORM filter package (OQ-018)
- Portal hostname or public URL
- Encryption-at-rest product
