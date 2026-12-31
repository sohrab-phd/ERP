---
id: SEC-RBAC-001
title: Role Permission and Scope Matrix
phase: 06-security-rbac-audit
status: in_review
version: 0.9.0
owners: [security-architect, business-control-owner]
depends_on: [APR-050, APR-049, APR-048, APR-042, APR-038, DOM-ACTORS-001, SM-SOD-001, APP-CMD-001, APR-007, APR-008]
last_reviewed: 2026-11-08
approval: null
supersedes: null
---

# Role Permission and Scope Matrix

## UAT-17 Production Manager declaration authorization

The Owner authorizes a current, customer-scoped Production Manager (`ACT-PLAN`)
to inspect the bounded production-fulfillment evidence for the selected Sales
order and declare eligible production-backed lines complete. This grants no
reopening, order amendment, Warehouse disclosure, Shipping or Finance authority.
The declaration must revalidate current scope and actual production evidence in
the command transaction and retain actor and audit history. Implementation status
and actual verification are in [UAT-17](../uat/UAT-17-FINAL-WEIGHING.md).
For mixed orders, the Production Manager's planning and declaration scope covers
only lines assigned to production by the immutable Sales assessment.

## UAT-17 Warehouse final-weighing exception

The Owner authorizes the current organizational Warehouse Manager, within its
installation and operational authority, to use a dedicated final-weighing
projection and record a complete-order measurement. The projection is limited to
Sales Order business number, eligible product references/descriptions, relevant
ordered and verified reference weights, readiness/weighing status and associated
measurement records. It does not disclose contact details, prices, discounts,
financial records, general Sales/Production documents, expanded Inventory or
genealogy data. Existing authorized Sales consumers may read the final weight
through an exact-customer-scoped contract. Shipping permission is not expanded.
The [UAT-17 report](../uat/UAT-17-FINAL-WEIGHING.md) records implementation and
verification status; authorization does not itself establish that either passed.

## MAN-01.06C staff-only organizational authority

Each internal account holds at most one human role. Existing action permissions
remain role-specific, but staff access is organizational across factory customers.
ACT-OP executes only valid dispatched operations at currently permitted stations;
it gains no planning, allocation or reservation action. ACT-SEC's persistent
business-write restriction remains. Staff-management entry points do not assign
ACT-CUST or accept manual customer entitlements. Customer records and operational
relationships remain intact. Historical exact-customer staff grants below are
superseded by this Owner policy; implementation and migration evidence are recorded
in the MAN-01.06 report.

## MAN-01.04 account-creation amendment — 2026-12-11

The Owner authorizes organizational ACT-SEC to establish an enabled new account
with an initial password, mandatory first change and no default grants. Server
generates the immutable person UUID. Existing pending enrollments and the separate
password-recovery restriction remain unchanged. The Owner explicitly accepts
that knowing the initial password enables the administrator to complete first
login as the employee; mandatory password change is not independent identity
verification. See [MAN-01.04](../uat/manual/MAN-01.04-ACCOUNT-CREATION-REFINEMENTS.md).

## MAN-01-FR-001 Application Administrator extension — 2026-12-10

Authority: explicit Owner request during MAN-UAT-01 and subsequent custodian /
backup clarification. The [delivery and verification record](../uat/manual/MAN-01-FR-001-ADMINISTRATOR-PORTAL.md)
owns current evidence; historical matrices below retain their original scope.

| Explicit ACT-SEC capability | Boundary |
| --- | --- |
| Account directory/search, profile/username update, activation/deactivation and lock/unlock of enrolled accounts | Stable person/account identifiers; no deletion; last usable administrator protected |
| Predefined role/customer/station/disposition grant administration | Current organizational scope only; no self grant change or mixed ACT-SEC/business-role authority |
| Session list/termination, last login, security/account activity history, force personal password change | No hashes, bearer digests, passwords, impersonation or arbitrary role creation |
| Seventeen bounded supervision projections: operational purchasing, completed purchases, proformas, customers, catalogues, inventory, sales, demand, production, stations, execution, residuals, weighing, packages, shipping, invoice evidence, Ledger trace references; existing forward/backward genealogy explorer | Current personal organizational ACT-SEC; explicit module allowlist; installation/authority/customer-context filtering; read-only owner projections |
| Invoice evidence viewing, printing and export | No issuance/modification; only implemented documentary information, no monetary or original-file claim |
| Sanitized application health/version | No infrastructure credentials, stack traces, database tools, deployment or restore controls |
| Application display setting: default supervision page size (10, 20, 30 or 50) | Installation-scoped, validated and atomically audited; no business or security policy settings |

ACT-SEC accounts are denied all business commands even if historical data contains
an additional operational grant. Selecting another role cannot bypass this rule.
The persistent administrator restriction survives removal of a genuinely held
organizational SEC role, including trusted bootstrap accounts. Revoking an absent
SEC role does not mark an ordinary employee restricted. Duty reassignment that
would remove this restriction needs a separately approved controlled policy;
the web application cannot clear it.
Account creation makes a disabled pending-enrollment record with an unknown
discarded credential; an administrator cannot activate it or set an employee's
password. Activation/recovery requests are audited but blocked until an independent
custodian is explicitly designated and securely provisioned. The approved future
flow requires identity verification, cryptographically secure single-use expiring
codes delivered exclusively by that custodian, employee-defined passwords, session
revocation after recovery and secret-free audit. No code delivery/redemption flow
is currently active. This resolves the earlier identity-feature deferral without
pretending operational enrollment is ready.

Backup management remains approved but unavailable pending an approved operational
provider and controlled recovery procedure; UAT-23 and production readiness must
verify these. General settings expose only the bounded display preference above.

## Owner-authorized P4b Sales browser boundary — APR-050

[APR-050](../00-governance/approved-baselines/APR-050-p4b-sales-ui-implementation-authorization.md)
authorizes only current personal exact-customer ACT-SALES within the trusted
installation/authority tuple for the seven specified browser routes. This is
bounded implementation authority, not P4b acceptance or a changed domain grant.

| Surface | Required current authority / permitted data |
| --- | --- |
| customers/query | Authenticated personal session, bounded intersection of exact Sales grants and configured Sales references. No org Sales prerequisite or full customer/grant array. |
| orders/query/detail, assessments/query/detail | Exactly one x-customer-id matching current ACT-SALES grant; scoped parent/child facts and whitelisted DTOs only. |
| stock/query | Same selected customer plus existing own DRAFT/SUBMITTED order/item. Inventory-owned eligible organization or same-customer AVAILABLE stock only; five-field projection. |
| commands | Same exact customer; fixed adapter for six unchanged accepted Sales commands and current durable replay policy. |

Org-only invoice-evidence Sales authority, WH/P4a visibility, ACT-CUST, temporary
and unrelated roles supply no Sales-workspace permission. Scope precedes labels,
predicates/limit/lookahead; fresh post-snapshot checks include every returned and
lookahead roster customer. No reservation/shipping/production action, monetary
field or wildcard. Codes currently all null: confidential-code filters match only
the empty established-safe set. [Implementation and actual evidence](../12-implementation-planning/P4B_IMPLEMENTATION_STATUS.md).

## Implemented P4a Inventory read exception — APR-048

Only current personal organizational ACT-WH in trusted installation=authority may
use DiscoverInventoryUnits/GetInventoryUnitDetail/ListInventoryLotUnits v1 under
[APR-048](../00-governance/approved-baselines/APR-048-p4a-inventory-visibility-implementation-authorization.md).
An ACT-WH selector is checked against a real current grant. Customer-bound,
temporary/shared, PROC/SEC/SALES/Customer/PLAN/OP actors gain no P4a admission.
The approved Inventory-only projection covers all3origins and five current/two
historical-detail states including customer stock, with NO customer/scope/demand/
reservation ownership/commercial/production documents, raw Ledger/audit/outcomes.
Rows are authorized in SQL before paging/enrichment; current account/session/grant
is checked freshly after snapshot release. No source-document permission or
Inventory write follows. Existing P1/P2 and legacy keyed-role policies remain.
The Owner accepted the bounded P4a software capability at
`6c0fbbbed05eeb81ccf7564b2bbd7cfc7caebf10`. [APR-049 acceptance](../00-governance/approved-baselines/APR-049-p4a-owner-acceptance.md).

## Implemented I2 receiving authority — APR-042 / SRC-007

| Operation | ACT-PROC | ACT-WH | ACT-SEC / ACT-CUST / unrelated |
| --- | --- | --- | --- |
| ConfirmPurchaseReceiving (including explicit changed W1/mismatch/excess/unordered) | Deny | Allow | Deny |
| GetReceivingArrival (whole physical arrival) | Deny | Allow | Deny |
| GetPurchaseOrderReceiving (all relevant order fields, driver included) | Allow | Allow | Deny |
| Modify original I1 PO via receiving/catalogue authority | No operation | No operation | No operation |

Every allow requires actual trusted individually authenticated current organizational
grants within installation=authority. No hardcoded employee names, automatic extras,
second approver, or privilege inherited from catalogue creation. Scope filtering
occurs before Inventory enrichment; shared truck is not authority over sibling
orders/cargo. Read freshness is checked after releasing the coherent snapshot;
write current authority is rechecked after waits and before final acceptance.
[Actual authorization and negative-test evidence](../12-implementation-planning/I2_IMPLEMENTATION_STATUS.md)
apply. Existing accepted I1 catalogue operations still allow both PROC and WH;
existing documentary, customer genealogy and standalone stock policies stay distinct.


## Implemented I1 operation policy — APR-038

| Operation | ACT-PROC | ACT-WH | ACT-SEC / ACT-CUST / unrelated |
| --- | --- | --- | --- |
| Register original operational PO with lines | Allow | Deny | Deny |
| Read original operational PO by reference/UUID | Allow | Allow | Deny |
| Read/select/add Material Type, Quality/Grade, Color | Allow | Allow | Deny |
| Modify original PO / post stock via I1 | No operation | No operation | No operation |

All allows require individually authenticated current organizational personal grants,
installation=authority scope, no customer binding or temporary actor, current checks
through waits and replay disclosure. [Executable policy/test evidence](../12-implementation-planning/I1_IMPLEMENTATION_STATUS.md)
preserves separate receiving and completed-purchase/proforma policies. Catalogue
addition never authorizes unexpected-goods acceptance by itself; SRC-007 resolves
B06 to explicit current ACT-WH receiving acceptance under the separate I2 command.


APR-008 retains historical structure approval. Current live OQ/source
reconciliation is delegated work, not human baseline approval.

Which `ACT-*` role may present which Phase 05 command family. This is
a permission catalogue, not an RBAC library and not named people
(OQ-019). Backend evaluation is required (INV-015).

Current Identity scope is authorized by APR-019. [ADR-0014](../00-governance/adrs/ADR-0014-local-identity-authorization.md)
implements explicit grants and deny-by-default command/target/result policies;
these business role rows are unchanged. No real people/delegates or OQ answers
are inferred. ACT-SEC administration requires organizational scope, never a
customer-bound grant; unknown business policy remains denied.

`ACT-QC` and every Quality permission below are future/deferred labels
only (OQ-005). The current factory has no Quality role or person.
These rows authorize no current-MVP QC command, hold, release, or
shipment gate and are not mapped to another employee or delegate.

## Standing rules

| ID | Rule |
| --- | --- |
| `SEC-001` | Actor must be an `ACT-*` role from DOM-ACTORS-001 |
| `SEC-002` | Temporary \* `(temporary)` identity → `GUARD_ACTOR` |
| `SEC-003` | `ACT-IPS` executes stock writes and never owns business policy |
| `SEC-004` | `ACT-QC` and `ACT-SHIP` command Inventory; they do not write stock tables |
| `SEC-005` | `ACT-CUST` is never A or R; portal order commands → `GUARD_PORTAL_MVP` |
| `SEC-006` | Sensitive pairs from SM-SOD-001 require two distinct human identities |
| `SEC-007` | Missing named second person or unanswered OQ → `GUARD_OPEN_POLICY` |

Permission here is “may present the command.” Write ownership stays
with the owning bounded context.

## Command-family permissions

| Family | May present | Executes stock if any | Second human |
| --- | --- | --- | --- |
| Sales inquiry/quotation/order (non-cancel) | ACT-SALES | no | no |
| CloseSalesOrder | ACT-SALES | no | no — OQ-007 recorded; payment is not a second-human guard |
| Sales cancel / hold after confirm | ACT-SALES | no | not a closed SoD pair; named authority stays OQ-019 if later required |
| PortalRequestInquiry / any PortalPlaceOrder | none in MVP | no | n/a — `GUARD_PORTAL_MVP` |
| Purchase Order draft/submit/send | ACT-PROC | no | no |
| RecordCompletedPurchase / RecordPurchaseProformaSent | individual current organization-scoped ACT-PROC | no | no — documentary evidence only, Owner APR-027; no PO approval/transmission/receiving/payment authority |
| ApprovePurchaseOrder | ACT-PROC | no | named approver OQ-019 |
| ReceiveGoods / DraftGoodsReceipt | ACT-PROC or ACT-WH | no (orchestration) | no |
| PostGoodsReceipt — normal manual MVP intake | individual ACT-WH; executor ACT-IPS; ACT-PROC has no second posting authority | ACT-IPS | no — Owner confirmation APR-021 |
| ReverseGoodsReceipt — later scope | architectural commander ACT-PROC or ACT-WH; authority remains OQ-015/OQ-019 | ACT-IPS | different human; not implemented by receipt increment |
| Reservation activate/consume/release | commander ACT-SALES or ACT-WH; executor ACT-IPS | ACT-IPS | no |
| Unit lifecycle except return-after-ship | commander ACT-WH or ACT-OP; executor ACT-IPS | ACT-IPS | no |
| ReturnUnit after SHIPPED | commander ACT-SHIP or ACT-WH; executor ACT-IPS | ACT-IPS | different from dispatcher (OQ-019) |
| Production plan/release/pause/resume | ACT-PLAN | no | no |
| Shop-floor operation facts | ACT-OP records; ACT-IPS posts | ACT-IPS | no — operator does not sign policy |
| AbortProductionOrder / post-post cancel | ACT-PLAN | ACT-IPS for reversals | residual/scrap already recorded; open: OQ-003 |
| Quality inspection and hold/release command (**future only**) | ACT-QC (deferred) | ACT-IPS if later commanded | Future named person OQ-005; no current-MVP Quality actor |
| Package / Shipment (normal confirmed demand, complete reserved Units) | individual ACT-SHIP; preparation/recording/loading/final dispatch; Owner APR-024 | ACT-IPS on dispatch | no; no payment/invoice gate |
| DraftShipment without customer/order | ACT-SHIP | ACT-IPS if later dispatched | exceptional authority OQ-019 |
| Invoice / Payment (non-void) | ACT-FIN | no | no |
| RecordIssuedInvoiceEvidence (APR-028 bounded documentary exception) | current individual organizational ACT-SALES only; Finance-Lite owns write | no | no; trusted recorder/issuer attribution, no external accounting registration |
| VoidInvoice / ReversePayment | ACT-FIN | no | different identity than issuer (OQ-019); ACT-SEC may be the recorded authority |
| Identity / audit administration | ACT-SEC | no | no stock writes |

`ACT-IPS` never appears alone as the second human.

## Query permissions

| Query family | May read | Isolation |
| --- | --- | --- |
| Own-BC documents | owning `ACT-*` | customer scope required |
| GetCompletedPurchase / GetPurchaseProforma | individual current ACT-PROC only, Owner APR-027 | exact installation/authority, organizational grant without customer scope; excludes customer and other-role access |
| GetAvailability / GetLedger / GetBalance / GetUnit | ACT-WH, ACT-SALES (availability), ACT-PLAN (allocation context), ACT-SEC (audit) | customer/resource visibility and recorded single organizational site scope (OQ-013) |
| TraceForward / TraceBackward | ACT-WH, ACT-SALES, ACT-SEC; ACT-QC only if future Quality separately enabled | rebuild-only; no source write |
| GetInvoice / GetPayment | ACT-FIN; ACT-SALES may see own-order invoices | customer isolation |
| GetIssuedInvoiceEvidence (APR-028) | current individual organizational ACT-SALES or ACT-FIN | exact installation/authority; mandatory owning customer/order binding; customer-scoped grants and unrelated roles denied |
| Portal customer reads | ACT-CUST through Sales-owned read port, only explicitly approved document whitelist before portal slice | Own customer only; OQ-010 visibility-only MVP, document list residual |

Query permission is evaluated independently from write-command permission.
Read-only portal visibility does not grant ordering. No role receives another
customer's payload by merely holding a command permission or claiming a role.

## Must not decide here

- Group, claim, or JWT shape (OQ-018)
- Real named holders of each role (OQ-019)
- Multi-site role grants (OQ-013)

## MAN-01.06A Owner amendment

Each human account may have at most one distinct role, with zero roles allowed
during setup and multiple valid scopes of that role allowed. Explicit role
replacement must be atomic, remove incompatible dependent grants, revoke
sessions and preserve immutable identity and audit history.

Appropriately customer/station-authorized ACT-OP records actual residuals and
scrap when completing operations, with existing conservation and traceability.
The former simultaneous ACT-PLAN/disposition requirement below is superseded.
This grants no allocation, reservation or planning authority; allocation remains
under the existing ACT-PLAN workflow and Sales reservations under ACT-SALES.

## Historical bounded production disposition (APR-025)

CompleteProductionOperation requires a current individual ACT-OP and exact customer grant. When residuals/scraps are supplied, that same authenticated person additionally needs an explicitly granted ACT-PLAN productionDisposition capability for that customer; default false. ACT-SEC administers the flag through existing grant/audit procedures. This is a permission distinction, not a new organizational role or second-person approval. Names, checkbox/manager IDs and mere ACT-PLAN membership do not supply it. Current permission is rechecked after Inventory lock waits and before completion; revoked disposition denies leftover replay. No leftovers requires no disposition. Planning/referral/issue use ACT-PLAN; Entry/declaration/start use ACT-OP. Queries require current ACT-PLAN or ACT-OP/customer and omit internal Sales bindings.
