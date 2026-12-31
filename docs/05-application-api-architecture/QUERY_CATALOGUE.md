---
id: APP-QRY-001
title: Application Query Catalogue
phase: 05-application-api-architecture
status: in_review
version: 0.7.0
owners: [solution-architect, api-architect]
depends_on: [APR-050, APR-049, APR-048, APR-042, APR-038, APP-CMD-001, DATA-GEN-001, APR-006, APR-007]
last_reviewed: 2026-11-08
approval: APR-007 historical structure; APR-038 bounded I1 implementation
supersedes: null
---

# Application Query Catalogue

## UAT-17 production fulfillment preview

`POST /ui-api/production/v1/fulfillment/preview` is an ACT-PLAN, selected-
customer-scoped preview of Sales-line production completion evidence. It reports
the observation as READ COMMITTED; the subsequent `DeclareProductionFulfillment`
command validates the evidence binding again under the Sales-order lock. It does
not itself declare completion. Current implementation and verification are in
[UAT-17](../uat/UAT-17-FINAL-WEIGHING.md).

## UAT-17 final weighing (scoped Owner accepted)

The Owner authorizes a dedicated organizational Warehouse projection of eligible
complete orders and their final measurements. The intended browser routes are
`POST /ui-api/weighing/v1/orders/query` and `/ui-api/weighing/v1/commands`; the
separate `/ui-api/weighing/v1/sales/read` uses an existing authorized Sales actor
and exact customer/order scope. The Warehouse list is bounded and cursor-paged;
its approved fields are described in the [role matrix](../06-security-rbac-audit/ROLE_PERMISSION_MATRIX.md#uat-17-warehouse-final-weighing-exception).
For a mixed order, eligibility requires the immutable Sales assignment and the
verified stock and production readiness evidence for every respective line. The
reference identifies the combined basis; it does not apportion an aggregate
measurement to individual lines.
The record is commercial measurement evidence, not an inventory quantity or
authorization to ship or invoice. Actual implementation, verification and
remaining readiness limits are recorded in [UAT-17](../uat/UAT-17-FINAL-WEIGHING.md).

## Bounded P4b Sales browser contracts — APR-050

Exactly six POST reads under `/ui-api/sales/v1/`, authorized by
[APR-050](../00-governance/approved-baselines/APR-050-p4b-sales-ui-implementation-authorization.md):

| Route suffix | Contract / owner |
| --- | --- |
| customers/query | ListSalesCustomers: current granted/configured reference intersection; Identity-issued private principal and Sales-owned labels |
| orders/query | DiscoverSalesOrders: exact orderId/state/itemType, selected customer, bounded summaries |
| orders/detail | Public GetSalesOrder through bounded browser wrapper; no private binding/MAKE reference |
| assessments/query | ListSalesOrderAssessments: own parent, all independent assessments, no assumed latest |
| assessments/detail | Public GetFulfillmentAssessment through wrapper; recursive DTO whitelist |
| stock/query | DiscoverSalesStockForItem: Inventory-owned eligible five-field projection for authorized order/item |

The seventh route `commands` is a fixed six-command adapter, not a read or new
business operation. Legacy bearer routes remain separate. Exact shape/filter/
null/error and bounds follow the [approved design](../12-implementation-planning/P4B_SALES_UI_WORKFLOW_AND_CONTRACT_DESIGN.md)
with APR-050 amendments. Default25/allowed10,25,50; UUID keysets, no totals;
signed actor/session/customer/query-bound original600s cursors, per-page RR
observation, no chronology/frozen traversal. Data and Identity checks are bounded/
abortable, with fresh authority after release. Commands retain4096-byte limits
and whole-kg demand distinct from fractional Inventory strings.
[Actual delivery status](../12-implementation-planning/P4B_IMPLEMENTATION_STATUS.md).

### Factory demo Sales iteration

The development candidate extends the Sales routes above. `customers/query`
accepts a bounded literal name/code search within the current grant intersection.
`stock/query` accepts a source category for advisory MAKE discovery. It keeps
the Inventory-owned field allowlist and observes available weight after existing
commitments. Sales order detail includes commercial decline and latest referral
evidence. Its state filter includes `DECLINED`.

`POST /ui-api/sales/v1/materials/query` discovers source material before an order
is recorded. It requires the current browser Sales grant for the selected
customer. The required `filters.sourceKind` and optional exact `internalCode`,
`unitId`, `widthM`, `thicknessMm`, `lengthM`, and `grade` filters apply before
paging. Dimensions use the unit named by each field. The observation uses the
same signed cursor and `observation.snapshotAt` contract as the other Sales
queries. Results contain eligible stock from the current customer or shared
facility stock. Receipt-origin internal and product codes, recorded dimensions,
and catalogue labels appear when present. A location label is provided when its
identifier matches the configured receiving location. Remaining, reserved, and available kg
are verified against Inventory Ledger and Balance. Unissued Planning assignments
do not change those quantities. Receiving references and third-party data stay
in the owning modules. The Planning demand detail resolves recorded MAKE source
identities against current availability and scope and retains the original
observed kg if eligibility changes. Same-scope historical Inventory origins
can still supply material codes and recorded specifications, with current kg
and custody omitted for an ineligible source. Source evidence is advisory and does not
certify compatibility, quality clearance, or stock commitment.

Production Planning adds `sales-reviews/query` and `sales-reviews/detail` under
`/ui-api/production/v1/`. The queue lists pending referrals for the selected
authorized customer. Detail includes the original demand and review outcome.
Review queries use the existing Planning snapshot and cursor bounds.

The targeted Planning correction retains these referral reads for compatibility;
the workbench uses a single `demand/query` for pending referrals and authorized
MAKE requests. Rows/detail include persistent `orderNumber`, `productionAuthorized`,
referral evidence and optional `planningRejection`. `filters.history:true` discovers
rejected requests. Production-owned item coverage removes already processed lines
from the new queue before page filling; unprocessed lines and exact outstanding
pieces proven by completed terminal results remain discoverable. Missing historical
counts and input/output kg do not imply a remaining piece quantity.
Referral review never grants MAKE authorization. Order summaries/details also
include the Sales business number, customer, matching product/quantity, proposal
count and actual latest station-block indication.

`materials/query` accepts exactly one of `productionOrderId` or Sales `orderId`;
the latter permits material review before draft creation under the same scoped
Planning authorization and eligible Inventory projection. Rejected orders are
denied. All existing cursor, availability and issue safeguards remain applicable.

Planning workbench details and commands require an explicit customer scope.
`customers/query` looks up configured names and optional codes within current
Planning grants. `demand/query` permits an unscoped request to discover only the
authenticated account's exact current Planning customer grants. A customer
header narrows the same query to one authorized customer. Each row identifies
its customer for subsequent scoped reads and actions. The server reapplies grant
checks to returned and look-ahead customers before responding. The discovery
query filters by literal `search` (customer, product type, grade or technical
description) and exact `itemType`. It summarizes the
approved MAKE demand, up to three lines, the proposal count, and up to eight
related production orders. `demand/detail` returns the full order lines; the
matching production orders can be paged in `orders/query` with `filters.orderId`.
`orders/query` accepts a single `state` or a bounded `states` set and returns
the bounded saved route on each summary.

`materials/query` allows exact internal code, kind, grade, and dimension filters
and accepts up to sixteen unique `unitIds` for rechecking nominated sources.
Results are eligible Inventory in the scoped Planning workflow. The read uses
Procurement's published receiving specifications when present. `orders/detail`
includes recorded planning material basis, where present, and authorized
physical-source evidence for assigned or issued allocations. The allocation's
planned kg and Inventory's recorded whole-unit issue kg are distinct. Issue
weight, issue time and custody come from the same production order's immutable
Inventory issue record. Availability remains subject to authoritative command
validation when Planning assigns or issues the unit.

The integrated MES route extension preserves optional `branches` (id, name,
requestedPieces) and each `route[].branchId` in Planning detail and execution
detail. Parallel operation readiness and predecessor material use the previous
operation in the same branch, while historical routes remain sequential.
Execution detail includes operation branch identity for separate branch monitoring;
operator/customer/station admission remains unchanged. These fields describe
independent split-demand paths, not assembly or cross-branch material merging.
See [MES delivery](../12-implementation-planning/P5B_MES_DEVELOPMENT.md#independent-parallel-paths)
for command validation, whole-unit isolation, quantity aggregation and limits.

## Implemented P4a browser-only Inventory reads — APR-048

| Query/version | Exact POST route | Authority / projection |
| --- | --- | --- |
| DiscoverInventoryUnits v1 | /ui-api/inventory/v1/units/query | Current personal organizational WH; eight exact filters; five current stock states, three source families; exact summary whitelist |
| GetInventoryUnitDetail v1 | /ui-api/inventory/v1/units/detail | Same WH; one Unit; current or zero-stock CONSUMED/SHIPPED; exact origin-specific source projection |
| ListInventoryLotUnits v1 | /ui-api/inventory/v1/lots/units/query | Same WH; authoritative Lot-associated Units including multi-Unit production batch, seven supported states; no aggregate/master |

[APR-048](../00-governance/approved-baselines/APR-048-p4a-inventory-visibility-implementation-authorization.md)
approves the exact [P4a contracts](../12-implementation-planning/P4A_INVENTORY_READ_CONTRACT_DESIGN.md)
and narrow Inventory-only customer-stock exception. No customer identity/scope,
commercial/demand/production documents, raw Ledger/audit or added browser roles.
Ledger-verified exact canonical integer/fractional kg strings; unreserved is
arithmetic, not eligibility. Default25/max50, signed query/filter/actor/session-
bound original600s cursors;8KiB request/128KiB response, per-page RR READ ONLY,
no cross-page snapshot. Final current authority AFTER snapshot connection release.
Refresh repeats the read without a command envelope or stock effect. Legacy keyed
Unit/Lot, Sales availability and I2 read contracts still apply to their own routes.
The Owner accepted the bounded P4a software capability at
`6c0fbbbed05eeb81ccf7564b2bbd7cfc7caebf10`. [APR-049 acceptance](../00-governance/approved-baselines/APR-049-p4a-owner-acceptance.md).

## Implemented I2 source-backed queries — APR-042

| Query/version / POST route | Current organizational roles | Projection |
| --- | --- | --- |
| GetReceivingArrival v1 / purchasing/receiving/arrivals/query | ACT-WH | Complete relevant shared header and independent accepted-unit/document/source/Inventory links across bounded pages |
| GetPurchaseOrderReceiving v1 / purchasing/receiving/orders/query | ACT-PROC or ACT-WH | orderId; LINES or RECEIVED_UNITS; original and actual fields, exact remaining/excess, all related receipt fields including driver, no sibling-order units |

Optional afterId/limit, default50/max100; response<=256KiB. Mandatory full item
retrievability is checked before source insertion; pages never truncate business
fields. Repeatable snapshot is bracketed by fresh personal grant checks outside it.
No SEC/customer/unrelated role grant, private bindings or sibling-cargo enumeration.
Shared W2/W3 remain labelled consignment evidence, not PO/unit weight allocation.
[Implemented contracts and test evidence](../12-implementation-planning/I2_IMPLEMENTATION_STATUS.md)
apply; original I1/documentary purchase query projections stay unchanged.


## Implemented I1 original-source queries under APR-038

| Query / version | Owner / authorized role | Projection |
| --- | --- | --- |
| GetOperationalPurchaseOrderByReference v1 | Procurement / organizational ACT-PROC or ACT-WH | Original complete order and specifications, R1-equivalent lookup |
| GetOperationalPurchaseOrder v1 | Procurement / organizational ACT-PROC or ACT-WH | Same business projection by technical UUID |
| ListInboundCatalogueOptions v1 | Procurement / organizational ACT-PROC or ACT-WH | Scoped exact-label selection or UUID-keyset page, default50/max100 |

See [implemented surfaces and disclosure boundaries](../12-implementation-planning/I1_IMPLEMENTATION_STATUS.md).
No creator/binding/key/private-documentary/receiving/stock fields or automatic SEC/
customer access. Existing documentary-purchase queries remain separately PROC-only.
Older generic GetPurchaseOrder naming is conceptual, not another implemented route.


Read models. Queries do not write Ledger, Balance, or posted documents.
Customer isolation applies (INV-015). Portal visibility is a Sales-owned
read (OQ-010 recorded). Portal ordering remains rejected in MVP.

Implementation authority follows [current bounded scope](../00-governance/CURRENT_PHASE.md) and the canonical gate/unlock; the earlier locked snapshot is historical.

## Queries that may be named now

| Query | Owner of the source | Notes |
| --- | --- | --- |
| GetCustomer / ListCustomers | Sales | isolation key required |
| GetInquiry / GetQuotation / GetSalesOrder | Sales | snapshot as posted |
| GetFulfillmentAssessment | Sales | |
| GetUnfulfilledDemand | Sales | not overdue |
| GetAvailability | Inventory (Balance + holds + reservations) | derived; INV-003 |
| GetReservation | Inventory | |
| GetPurchaseOrder / GetGoodsReceipt | Procurement | qty truth is Ledger after post |
| GetCompletedPurchase / GetPurchaseProforma | Procurement | APR-027 immutable documentary evidence, internal org ACT-PROC only; no stock truth or candidate PO lifecycle |
| GetInventoryUnit / GetLot / GetLedger / GetBalance | Inventory | Balance must reconcile to Ledger |
| GetProductionOrder / GetOperation / GetAllocation | Production | |
| GetInspection | Quality | |
| GetPackage / GetShipment | Shipping | |
| GetInvoice / GetPayment | Finance-Lite | not legal GL |
| GetIssuedInvoiceEvidence (APR-028) | Finance-Lite | keyed immutable evidence, current organization ACT-SALES/ACT-FIN, mandatory order/customer binding; no monetary invoice/payment state |
| TraceForward / TraceBackward | Genealogy projection | rebuild from DATA-GEN-001 source facts if stale (INV-019, FIND-G-014); not from Ledger/Balance |

## Must not exist as writes

- EditGenealogy
- AdjustBalance
- PortalPlaceOrder (MVP)

## Open

- Decimal display scale (OQ-001 residual; official stock UOM is kg)
- Pagination and volume (OQ-014)
- Query transport and cache package (OQ-018 residual)

## Delivered Genealogy trace contract

[APR-026](../00-governance/approved-baselines/APR-026-genealogy-trace-scope.md) and the [actual implementation](../12-implementation-planning/GENEALOGY_TRACE_IMPLEMENTATION_STATUS.md) bind TraceForward/TraceBackward. GET `/genealogy/forward|backward/<kind>/<UUID>` accepts lower-case kinds unit, lot, receipt, package, shipment, fact, operation, order, batch and sales_order. One exact x-customer-id UUID plus an individual Bearer session is required; current ACT-WH, ACT-SALES or ACT-SEC must have that exact customer grant. Organizational receipt authority alone and ACT-CUST do not grant commercial trace.

All owner reads share one bounded read-only REPEATABLE READ snapshot; authority is checked freshly before/after it, with the final check after release. Unknown/foreign roots yield no trace (HTTP404); unsupported/revoked access is denied. Fixed bounds: depth32, nodes256, edges1024, source rows256 per collection, source-port calls1024 and encoded result256KiB. Overflow raises GUARD_INVARIANT (HTTP422) without a partial graph. Technical errors return sanitized503. No request body, query options, browser Origin or caller role header. Results are no-store/nosniff.

Typed nodes, recorded intake metadata, fact-keyed material edges, exact kg meanings and nonpropagating association references describe committed sources only. Multi-parent output kg is the result total, not an invented contribution per parent. No source/stock/audit/outcome mutation or EditGenealogy. Trace is not a generic source dump or portal endpoint. General pagination/cache choices in the open list remain for other queries and later evidenced scale requirements.
