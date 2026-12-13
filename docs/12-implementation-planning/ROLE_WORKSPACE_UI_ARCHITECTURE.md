# Role-based workspace UI architecture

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
