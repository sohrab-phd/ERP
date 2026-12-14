# Role-based workspace UI architecture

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
