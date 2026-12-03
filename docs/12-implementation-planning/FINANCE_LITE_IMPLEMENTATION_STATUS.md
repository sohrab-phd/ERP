---
id: IMPL-FINANCE-LITE-001
title: Finance-Lite invoice evidence implementation status
phase: 12-implementation-planning
status: accepted
version: 0.3.0
owners: [delivery-lead, chief-solution-architect]
depends_on: [APR-028, APR-029, PLAN-FINANCE-LITE-001, INV-012, INV-014, INV-015, INV-016]
last_reviewed: 2026-10-11
approval: APR-028 product scope; engineering DoD accepted; APR-029 formal Owner acceptance
supersedes: null
---

# Finance-Lite — Invoice Evidence First

## Role-specific invoice evidence UI — 2026-12-03

The Owner directs continued implementation of supported invoice/document evidence,
separate from payment settlement. Source reconciliation checked the original
factory questionnaire, Section 9 (and Section 5 invoice/weight responsibilities),
clarification C-06, the Detailed Architecture and Design Report and this accepted
Finance-Lite contract. The original DOCX source paths/hashes are retained in the
[existing source register](ERP_UNFINISHED_WORK_AND_UI_COVERAGE.md#authority-and-conflict-reconciliation).
Deposit/remainder, cheque/promissory documents and known-customer credit are
established methods; the estimated/final weight-price/cutting-fee formula and
Pour-Ebrahim → Ghaffari invoice handoff are established facts. The external system
is outside ERP integration. Architecture examples/defaults do not resolve the
[single remaining monetary/payment policy list](../00-governance/registers/OPEN_QUESTIONS.md#what-the-factory-has-not-specified-about-customer-payment).

This increment provides a native Persian RTL interface over the existing
`RecordIssuedInvoiceEvidence` and keyed read service: organizational ACT-SALES
records/reads, organizational ACT-FIN reads only. It records an already-issued
reference, Gregorian issue date, existing order and matching customer. There is
no invoice issuance, monetary calculation, payment posting/allocation, instrument
clearance, credit creation, commercial closure or external-system transmission.
Current scoped Sales discovery remains separate; organizational invoice authority
does not grant customer/order browsing. An authorized existing Sales order may
supply its known identifiers to the entry form; manual exact identifiers remain
available without adding a Sales state prerequisite.

Closed browser routes reuse the existing same-origin/CSRF adapter and backend
authorization. Immutable confirmation, attributed canonical readback and the P1
encrypted pending/interlock machinery preserve exact same-key recovery. Finance
has no write controls, and backend checks reject forged selectors or scoped-only
grants. Successful entry clears only the entry form. Private views clear on
logout/authority loss; late reads cannot restore them.

DoD: integrated SALES/FIN navigation, no broadened Sales discovery, matched
reference validation, exact replay/conflict, scoped/FIN-write denials and unchanged
Sales/Inventory in real PostgreSQL; actual Chromium read-only/write/recovery,
prefill, safe-rendering and reflow proof; relevant passing checks and independent
technical/security review. Final verification and local commit are recorded at
completion. Actual personnel grants, unresolved policies and pilot operations
remain separate.

Engineering ACCEPTED:445/445 current unit tests,19/19 focused real-PG invoice/Sales
browser tests and the expanded organizational-authority scenario PASS, zero skips.
That scenario proves the org-only Sales roster is empty, known order details are
forbidden, FIN cannot write, scoped-only/SEC actors cannot read and current grant
withdrawal denies reads/replay. Six actual Chrome158 invoice checks PASS, including
FIN read-only375px, exact Sales prefill, committed reply loss/reload/replay,
accepted-readback400 and late FIN response after logout. Six Purchasing recovery
regression checks also PASS; both loss hooks require an actual HTTP200 accepted
outcome before dropping the reply. Existing Sales registration Chromium regression
PASS with14 retained screenshots. Sales state and Inventory Ledger remain unchanged.

Final build, pinned-runtime preflight, lint, formatting, import boundaries and
diff checks PASS. Independent Engineering/API, Database, Security and QA/UX review
closed all required findings; no known high/critical issue remains. Evidence:
`artifacts/tests/invoice-evidence-{unit,focused,boundary,chromium}.log`,
`artifacts/tests/invoice-evidence-browser/chromium.json`,
`artifacts/tests/purchase-evidence-regression.log` and
`artifacts/tests/invoice-sales-regression.log`. The earlier complete PG regression
and corrected browser rerun are retained in the Administration delivery record;
unchanged domain persistence was not redundantly rerun. Hosted CI and factory UAT
were not run. The local delivery commit is reported in the completion message.

STATUS: ACCEPTED for engineering delivery and formally accepted by the Owner
on 2026-10-11. [APR-029](../00-governance/approved-baselines/APR-029-weighbridge-scope-review.md)
records Owner-confirmed push of delivery commit `67e3346dc93584123885cefb228c960f8940a7f6`
and acceptance of the reported tests/reviews/documentation. No repeat acceptance
is required. Factory UAT and deployment remain separate gates. Product authority
is the actual Owner
[APR-028 scope/policy decision](../00-governance/approved-baselines/APR-028-finance-lite-continuation.md),
after accepted/pushed Purchasing `b2619790ca7f20a57978279cd7392199c331f0b3`.
The [plan/DoD](FINANCE_LITE_PLAN.md) replaces the earlier planning gate only for
this approved evidence scope. Open financial-policy residuals remain open.

## Delivered responsibility and workflow

Finance-Lite records immutable evidence of an already-issued customer invoice.
This preserves the factory's Sales invoice workflow and independent external
accounting registration. No invoice is generated by this software. The evidence
UUID identifies each record; reference/date/order/customer describe it. Different
genuine records may share a reference or order; no official numbering, fiscal
sequence or one-invoice-per-order policy is inferred.

Only an individually authenticated current organizational ACT-SALES can record
and read evidence. Current organizational ACT-FIN reads only. ACT-SEC manages
grants through existing Identity but receives no automatic invoice access.
Customer-scoped grants and Procurement/Production/Warehouse/Shipping/portal/other
roles are denied. Role titles and employee names confer no software permission.
Trusted installation/authority and personally issued session contexts are used;
copied contexts and client identity/organization overrides cannot supply authority.

The Sales-owned `invoiceReference` port validates existing order/customer in the
same transaction through existing scoped SalesStore contracts and the Sales FK.
It returns only canonical order/customer IDs, never commercial internals. No
confirmed/delivered order state was required by the Owner, so the evidence port
does not introduce that gate. Existing customer-scoped Sales workflows remain
unchanged. Finance-Lite never imports Sales persistence or writes Sales state.

## Public contracts

POST `/finance/invoice-evidence`: `RecordIssuedInvoiceEvidence`, contract v1,
target kind `invoice-evidence` with a stable UUID, stable UUID idempotency key,
empty preconditions and exactly four payload fields:

| Field                    | Contract                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| invoiceDocumentReference | Nonempty valid Unicode, no controls, <=128 UTF-8 bytes; meaningful external reference supplied by authorized Sales user               |
| issueDate                | Real YYYY-MM-DD calendar date in years 0001-9999; actual issue date supplied by user, no invented shipment or future-date restriction |
| salesOrderId             | Existing canonical Sales order UUID in the trusted organization                                                                       |
| customerId               | Existing owning customer UUID matching that order in the same organization                                                            |

Actor, organization, time, money, status and extra fields are rejected. Successful
command data is `{ evidenceId }`, event `IssuedInvoiceEvidenceRecorded`. No invoice
state or monetary balance is returned. Missing/mismatched/foreign Sales references
share a safe GUARD_STATE rejection. New keys on occupied UUIDs reject
GUARD_IDEMPOTENT_DUP for equal facts or GUARD_CONFLICT for changed facts.

GET `/finance/invoice-evidence/{uuid}`: `GetIssuedInvoiceEvidence`, returning id,
the four documentary fields, trusted authentication principal issuer/subject and
database recordedAt. Issuer/subject attribute the actual authenticated recorder;
no separate external preparer identity is invented. Binding, credentials, session
data and finance state are omitted. Missing/foreign organization facts yield 404.

Existing personal bearer sessions, closed/bounded JSON body, no-store safe
responses, route/method checks, duplicate-selector checks, Origin rejection,
16-active-operation bound, transaction/SQL deadlines apply. Writes also use the default command-admission recovery fence.
`x-erp-role` selects an explicitly granted role (ACT-SALES default; ACT-FIN reads
only), never grants it. Customer-scope selection headers are rejected. Outcomes
use existing 200 accepted/replay, 422 durable rejection, 409 bound-key conflict,
401/403 personal/current-access denial, 400 invalid, 404 absent, 405 method and
503 technical/uncertain response conventions. Technical uncertainty is resolved
with the original key, not a fresh-key duplicate.

## Persistence, integrity and ownership

Additive migration `0016_invoice_evidence.sql` creates `finance.invoice_evidence`.
Scoped PK is installation/authority/evidence UUID. Scoped composite FK references
the existing Sales order/customer unique key; Sales already requires the customer
to exist in that organization. Store documentary facts/binding, principal issuer/
subject, ACT-SALES, request/key and DB clock timestamp. Date/reference/role bounds
and FK are enforced in PostgreSQL. No reference-uniqueness index or Sales mutation.

Runtime receives finance USAGE and SELECT/INSERT only; UPDATE/DELETE/TRUNCATE/DDL
are denied. Owner and runtime remain distinct restricted roles. Application
advisory identity lock serializes competing evidence UUIDs, followed by fresh
lookup and current authorization. Permission is rechecked after Sales validation;
reads recheck after their lookup. Fact, terminal outcome and decision audit share
one envelope transaction, including rollback on late handler/audit/outcome failure.
Accepted/rejected replay rechecks current authorization before disclosure.

Audit retains the original organizational actor grant and trusted personal
attribution. The scoped fact UUID links the mandatory owning customer/order on
the immutable evidence record; no documentary customer payload is copied into
audit/log safe details. See [audit semantics](../06-security-rbac-audit/AUDIT_TAXONOMY.md).

## Executed validation and independent review

Windows, retained pinned Node24.21.0/npm11.19.0, TypeScript6.0.3, pg8.23.1 and
actual PostgreSQL18.6/UTF8. Disposable acknowledged test database is distinct from
dev; restricted migration owner/runtime identities are verified by root scripts.
No Linux/WSL, production reset, installer/ACL work or replacement package version.

| Check                                            | Result                                                                                                                        |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Pinned preflight                                 | PASS                                                                                                                          |
| Typecheck/build                                  | PASS                                                                                                                          |
| Unit suite                                       | 177 PASS, zero failures/skips; includes seven new Finance cases                                                               |
| Focused PostgreSQL/HTTP                          | 20 PASS, zero failures/skips; 18 domain/persistence and two composed HTTP cases                                               |
| Reset / migration dry-run                        | PASS; 16 additive migrations, no pending migration after reset                                                                |
| Full root `npm run verify`                       | PASS: preflight, format, lint, boundaries, typecheck, 177 unit and 260 real PostgreSQL integration tests; zero failures/skips |
| Independent engineering/API/database/test review | PASS; no blocking defect or required improvement remains; completed root evidence reviewed                                    |
| Independent application security review          | PASS; no required product finding or high/critical issue; completed root evidence reviewed                                    |

Tests prove validated Sales references without an extra state gate, repeated
document references, trusted attribution, unchanged Sales/foreign state, genuine
role/customer/foreign-org/foreign-installation isolation, forged-context rejection,
accepted/rejected replay and conflicts, separate-person real advisory-lock races,
session/grant revocation at envelope/evidence/query waits, actual INSERT rollback
through handler/audit/outcome failures, lost server-confirmed COMMIT recovery,
scoped FKs, documentary checks, immutable privileges and default command-admission recovery fence.

Initial validation caught and corrected fixture-only issues: Finance's FK requires
its table in the same shared Sales TRUNCATE, and synthetic account usernames must
follow existing lowercase Identity rules. Relevant checks were rerun after fixes.
Independent nonblocking namespace wording and audit owner-association notes were
clarified in the plan/taxonomy; command catalogue ownership and command-admission
fence wording were also clarified. No business policy or acceptance requirement was
weakened. The default PATH Node24.13 preflight failed and is excluded from proof;
reported acceptance runs use the retained pinned Windows runtime.

Security review covers current personal grants/object scope, revocation/replay,
parameterized SQL, mass assignment, safe error/data minimization, races/atomic
audit, least privilege and resource limits. No browser renderer, cookies, files,
outbound destination or new dependency is introduced; corresponding browser/file/
SSRF risks are outside this changed surface. Dependencies/lockfile are unchanged;
no fresh dependency advisory scan or certification is claimed.

## Limits, progress and next task

Documentary backend only. No monetary Invoice machine, prices/tax/discount/rounding,
commercial weighbridge kg, cutting fees, payment/deposit/instrument/credit/balance,
allocation/settlement/correction, external upload evidence/API, PDF/attachments/
transmission, portal or browser UI. These remain future business decisions;
OQ-012 remains answered and no commercial/payment residual is closed. Existing
Sales/Shipment/Inventory/Production/Procurement state is untouched. Personal grant
configuration, factory UAT and production cutover remain separate human work.

## Overall committed capability progress

This is the eleventh accepted backend capability, delivered in commit
`67e3346dc93584123885cefb228c960f8940a7f6`, formally Owner-accepted and confirmed
pushed on 2026-10-11. Finance-Lite remains partially implemented. Reported test
results above are the original implementation runs, not this documentation update.

1. SLICE-ENVELOPE foundation — durable commands, transactions, atomic outcome/audit and health.
2. Identity/authorization foundation — personal accounts, revocable sessions and explicit grants.
3. SLICE-IPS — sole exact-kg Ledger/Balance posting, no negative stock.
4. SLICE-PURCHASE receipt increment — atomic manual receipt, Lot/Unit origin and stock.
5. Sales stock-demand increment — scoped demand/fulfillment and confirmation.
6. Reservation increment — customer-bound requests/activation and serialized demand priority.
7. Shipment increment — reserved-Unit packaging/loading and atomic dispatch.
8. SLICE-MAKE — routed production, exact mass balance, WIP/final and source facts.
9. Genealogy — source-backed bidirectional customer-scoped trace.
10. SLICE-PURCHASE purchasing increment — completed-purchase and optional sent-proforma evidence.
11. Finance-Lite invoice evidence — immutable issued-document reference/date, bound Sales order/customer and personal attribution.

Current project state:

- Backend supports intake, stock demand, reservations, dispatch, routed production and material trace.
- Purchasing and issued-invoice evidence support documentary coordination with restricted personal grants.
- Browser workflows, commercial calculations and payment settlement remain undelivered; factory UAT and production cutover remain separate.

Current authorized planning task: [Weighbridge factory clarification and conditional implementation preparation](WEIGHBRIDGE_IMPLEMENTATION_PLAN.md)
under APR-030, after Owner acceptance/confirmed push of its scope review. Ticket
policy, finalized plan and explicit product gate approval are required before
implementation; protocol details block deferred automation.
Monetary Finance-Lite/payment allocation requires
separate business-policy approval. Remaining major areas: those financial branches,
weighbridge/device adapter, portal visibility/reporting/UI, correction/restore,
factory UAT and cutover. No invented percentage-complete metric.

COMMIT: `67e3346dc93584123885cefb228c960f8940a7f6`.
OWNER ACCEPTANCE / PUSH: CONFIRMED 2026-10-11 (APR-029); no repeat approval needed.
