# Role-based workspace UI architecture

## Station-agnostic configuration (UAT-11B)

Administrators create and maintain named physical stations with an optional
description and active state, without choosing an operation type. Stable station
identities drive grants, manager responsibility, routes and execution. Historical
classification values remain in the database, but do not determine behavior or
appear in current operator presentation. Manager route and responsibility choices
come from the configured catalog. Task instructions retain PROCESS and TRANSFORM
semantics, material safeguards and explicit manager dispatch. Migration 0039 is
required and has not been applied to development. The earlier type-based sections
below describe the historical UAT-11A/12 checkpoint. See [UAT-11B](../uat/UAT-11B-STATION-AGNOSTIC.md).

## Owner decision: machine suitability and station scope (UAT-12)

Physical station names and counts are configurable within supported operation
types. For each production order, the Production Manager chooses the appropriate
stations and their sequence and assesses machine suitability and technical
capacity. Machine specifications, capacity configuration, automated capacity
validation and equipment management are outside project scope; the absence of
capacity configuration is not a product defect or acceptance blocker. No UAT-12A
is to be initiated. Existing physical station identities, administrator grants,
manager-controlled responsibility and explicit successor dispatch remain in place.
See the [Owner decision](../00-governance/registers/DECISIONS.md#uat-12--scoped-acceptance-and-machine-capacity-boundary)
and [UAT-12 evidence](../uat/UAT-12-GUILLOTINE.md).

## Factory station configuration principle (UAT-11)

Real accounts, organizational responsibilities, physical stations and permissions
must be supported through administration and configuration, independent of demo
identities and data. A supported operation type is distinct from a physical station
instance. UAT-11A implements scoped catalog identities, immutable operation type,
configurable name and active status, with instance-based grants, responsibilities,
routes and execution. Administrator configuration and manager responsibility are
distinct; operators automatically enter their assigned instance. Existing execution
remains instruction-mode based, accepted by the Owner for the scoped checkpoint;
evaluate operation-specific UI requirements in their respective UAT suites.
Migration and acceptance limits are in the [execution record](../uat/UAT-11A-EXECUTION-PLAN.md).

## Owner-approved operational station responsibility (UAT-10)

Administrator station grants define eligibility. The Production Manager defines
the persistent current operational station; each station has at most one
responsible operator and each operator at most one station. Operators do not
select that station. Tasks stay station-owned, independent of login state.
Session presence is an observation, never physical presence or a responsibility
lease. Routine changes involving in-progress tasks are rejected; security
revocation and deactivation remain immediately effective. Scheduling, shifts,
automatic takeover and specialized mid-operation handover are excluded.
Employee-specific task assignment is not required. Implementation and evidence
are recorded in [UAT-10](../uat/UAT-10-GENERAL-OPERATOR.md). The manager now has a
dedicated station-management page and real compact summary; the operator opens
the assigned station automatically and receives manager guidance if unassigned.
Actual isolated Chromium verified assignment, task completion to the pending
dispatch queue, end-assignment and no-assignment feedback. Independent review is
pending; migration 0037 was subsequently applied to development. The Owner accepted the implementation
within its verified scope; disposable historical tasks require no recovery mechanism.

UAT-09 dispatch correction is Owner-accepted within its verified scope; migration
0036 was applied to development before UAT-10. Operator
task completion remains explicit and the manager workspace has a task-specific
pending-dispatch view. Its legacy completion fallback passed a focused owner-command
test; maximum-page performance benchmarking is deferred. Installation isolation
and trusted-runtime authentication checks carry forward to UAT-23;
see [UAT-09](../uat/UAT-09-PRODUCTION-PLANNING.md)
for the transition, security review and verification limitations.

MAN-03.02 received Owner manual acceptance with 8/8 final checks passed.
This is distinct from the successful isolated verification recorded below;
independent engineering review remains pending. Authoritative whole-order
received and remaining totals remain unavailable across separate snapshots.
The cause of the original observed read failure remains unconfirmed: the
read-error propagation path was identified and corrected, but the triggering
failure was not established. UAT-PO-001 remains reserved for later UAT.

MAN-03.02 latest Owner-directed refinement: the order reference and isolated
YYYY/MM/DD Jalali date persist above three exact original-order metric cards.
Keyboard-operable tabs have distinct headings; progress again includes ordered
units, and a successful empty history has no empty-page numbering. Receiving
reads are invalidated when returning to order details. An isolated Chromium /
PostgreSQL 18.6 check passed metrics, date isolation, tabs and keyboard,
empty history, ordered count, and delayed stale responses across both history
and details navigation. Build and UI skill integrity verification passed. The
Owner confirmed the apparent sidebar displacement and clipped order-details
table were screenshot artifacts; those accepted areas were not modified or
retested. Independent review could not run because the reviewer service reached
its usage limit and remains pending. The later 8/8 Owner acceptance is above.
The standard development launcher was restarted after preflight confirmed the
target, migration checksums and demo credential file; HTTP readiness returned
200. No development business data was used for testing. Whole-order received
and remaining totals remain unavailable across independent page snapshots;
consignment weights retain their existing meaning. UAT-PO-001 remains reserved.

MAN-03.02 Owner follow-up: a receiving read failure could propagate into
the generic action handler's uncertain-write message; the cause of the original
observed failure remains unconfirmed. Lookup reads now report
read failure and retry locally; write recovery remains separate. The order summary
persists across tabs and calculates ordered count/weight from original lines using
integer arithmetic. Whole-order received/remaining totals remain unavailable
because pages have separate snapshots. Isolated Chromium checked a 21-line order,
21 actual receiving discrepancies over two pages, exact summary, tabs, loading,
failure/retry, and desktop/mobile workspace. The standard development launcher
was restarted after target, migration history and demo-provisioning preflight.
At that time manual review remained pending; no development business data was used for testing.

MAN-03.02 follow-up: an isolated Chromium/PostgreSQL test created 21 actual
receiving records with accepted weight discrepancies and verified both paginated
history pages display ordered and actual weights and the difference indicator.
The standard development launcher was restarted with the updated UI after
verifying its target, migration checksums, demo account presence and unchanged
credential file. Manual review was made available at http://127.0.0.1:56310/.
Earlier statements below that discrepancy verification and deployment were
pending are historical. Whole-order receiving totals remain unavailable because
the paginated views have separate snapshots.

## MAN-03.02 purchase order lookup

The following paragraph records an earlier verification stage; its pending
discrepancy, deployment and manual-review statements were superseded by the
later evidence and Owner acceptance above.

The lookup view groups original order, receiving progress and received-unit
history into tabs. The ordered-unit count is calculated exactly from the complete
original order; whole-order received/remaining totals are explicitly unavailable
because the existing paginated receiving reads have separate snapshots. Reported
source/destination weights remain whole-consignment evidence, not order or unit
weight. Isolated Chromium covered navigation, tabs, empty receipt history,
technical-details presence and desktop/mobile workspace reflow; multi-page
discrepancies, loading/error injection and long-page sidebar scrolling were not
verified in this focused run. A later isolated 21-line browser check passed
two-page line progress, loading/error/retry and a long-page sidebar viewport
check. It did not create received units with discrepancies, so multi-page
received-unit discrepancy verification remains open. Manual review and complete
verification remain open; the new build has not been deployed to development.

## MAN-03.01A–C Owner acceptance

The Owner accepted the purchase-order UI, shared Jalali calendar standard,
order-line management and exact ordered-weight summaries after 24/24 final manual
checks. MAN-02.02E catalogue selection and independent-line behavior were
demonstrated; other unverified assertions remain open. Cross-module catalogue
verification (MAN-02.02F), catalogue case/whitespace normalization policy,
optional date clearing in applicable evidence forms, and remaining invoice and
procurement business-workflow UAT remain outstanding. Prior calendar convention
blockers below are historical and resolved by the MAN-03.01C Owner decision.

## MAN-03.01C Owner calendar decision

The Owner approved limiting UI calendar selection to the existing verified
Jalali 1206–1498 profile while preserving broader backend Gregorian contracts
and historical data. The shared picker now supports Gregorian evidence values
through date-only conversion; existing values outside the selection range are
retained unchanged unless the user deliberately selects another date. Earlier
MAN-03.01B convention-decision statements below are historical. Purchase-order
layout retains exact ordered-weight calculations and the existing write flow.
All five identified editable fields now use the shared picker: purchase-order
date, receiving arrival date, purchase evidence date, sent-proforma date, and
invoice issue date. No editable Sales date or datetime field was found in the
operator-source inventory. The three evidence fields retain Gregorian API values.
Isolated Chromium exercised purchase/sent evidence including boundary/leap
round trips and out-of-range cancel preservation (run1797243786139); the
invoice picker and submission were exercised in focused run1797243658923.
Purchase-order layout/screenshots were checked in `artifacts/tests/man0301c-order/`;
receiving calendar and typing/paste checks retain prior isolated evidence
`artifacts/tests/man01-verification/1797197340279-browser/browser.log`.
Owner manual acceptance remains pending.

## Calendar-only date selection

All user-facing editable dates, including filters, use the shared Persian/Jalali
calendar. Manual typing and pasting are disabled while keyboard calendar
navigation, month/year selection and Today remain available; optional dates can
be cleared. Preserve required/optional semantics, ranges, representations,
time/timezone behavior and existing defaults. Read-only historical dates are not
changed merely for presentation. This is the standard for future UI development.

MAN-03.01A implementation is partial: purchase-order registration and receiving
arrival Jalali fields use the shared picker. Purchase evidence purchase date,
sent-proforma date, and invoice issue date remain manual Gregorian controls. Their
existing 0001–9999 Gregorian range exceeds the current verified Jalali calendar
profile (1206–1498); implementing a verified full-range adapter remains open.
No datetime controls were found in the operator-source inventory. The global
calendar-only requirement is not complete until those fields are safely migrated.

MAN-03.01B inventory confirms five editable date fields and no editable Sales
date or datetime control in current operator sources. The three Gregorian
evidence dates accept 0001–9999, beyond the approved University of Tehran
1206–1498 Jalali profile. A full-range Persian representation needs an explicit
proleptic convention (including pre-epoch years) and independently verified
conversion; no convention was silently selected. Owner decision is pending.
Receiving arrival calendar passed isolated Chromium leap-date, no-default,
typing/paste and 375px checks (`artifacts/tests/man01-verification/1797197340279-browser/browser.log`).
The three Gregorian controls remain manual and global compliance remains open.

## MAN-02.02A shared catalogues

The procurement catalogue page presents product type, quality and color as
keyboard-accessible tabs with a value table, selected-catalogue add form,
refresh and explicit partial-page navigation. Existing services, exact-title
validation and order-line selection remain in use. Isolated Chromium/PostgreSQL
verification covered tab switching, 102-record pagination, independent additions,
query failure/retry, focus preservation and 375px layout; evidence:
`artifacts/tests/man01-verification/1797177276168-browser/browser.log`.
The Owner accepted the redesigned UI. Catalogue business functionality remains
subject to manual UAT. No development data was used for testing.

The Owner accepted MAN-02.01A–B after 12/12 final manual UI checks passed.
This acceptance covers the workspace UI; procurement business workflows remain
subject to their manual UAT. Outstanding issues and deferred requirements remain.

## MAN-02.01B procurement dashboard

The procurement dashboard now shows full-population counts of recorded purchase
orders and their lines, recent orders with links to the existing detail workflow,
and existing action shortcuts. A bounded Procurement-owned read projection
supports reference search and cursor pagination, with current organizational
ACT-PROC authorization and installation/authority filtering. Counts cover the
entire filtered population, not just the page. No write workflow changed.
Isolated PostgreSQL checks passed 2/2 (22 orders, 23 lines, pagination, search,
wrong-role and revoked-session denial, installation separation); isolated
Chromium verified empty/error/retry, real order/detail, responsive layout and
the administrator workspace. Evidence: `artifacts/tests/man01-verification/`
runs `1797172876544-integration` and `1797172897723-browser`.
This supersedes the earlier lack-of-list limitation described below. Owner UI
acceptance remains pending; no commit or push.

The Owner approved two presentation patterns selected from effective roles and
workspace capabilities, never demo usernames. These patterns do not grant roles
or permissions.

Desktop workspaces apply to application administration, procurement, warehouse,
sales, shipping, finance and invoicing. Reuse the accepted Persian RTL
administrator visual language and shared responsive right-side collapsible
navigation. Land on a role-specific dashboard with existing authorized shortcuts
and real summaries or recent records only where supported. Preserve established
forms, tables, feedback and accessible navigation.

Tablet workspaces apply to production planning and production-line operators.
Use a compact header and touch-friendly top navigation with direct workflows,
without a dashboard landing or permanent sidebar. Aim for 48 CSS px touch
targets, 8 px spacing and readable 16 px inputs; support both orientations,
avoid hover-only interaction, reduce typing and use appropriate numeric input
modes. Prefer readable task cards over wide tables when appropriate. Show clear
loading, connection, error and result states. Prevent duplicate submissions,
preserve idempotency and authorization, and never automatically replay an
uncertain write.

MAN-02.01A implements the procurement desktop workspace only. Other workspaces
adopt these patterns incrementally in their own authorized manual UAT scenarios.

Procurement reuses the established administrator shell styling and a reusable
desktop workspace presentation component. Its dashboard offers existing action
shortcuts. Current procurement reads require a known order or document ID, so a
procurement-wide recent-record list and totals are unavailable; none are invented.
Isolated Chromium/PG verification checked the procurement default dashboard,
receiving, registration, catalogue and evidence navigation, 375px overflow and
the existing administrator workspace after role change. Evidence:
`artifacts/tests/man01-verification/1797155928053-browser/browser.log`.
This focused browser check did not submit business transactions or exercise
unsaved-change guards. Independent source review found no authorization blocker;
Owner review of the revised procurement UI remains pending.
