# MAN-01.03 — User management refinements

## Subsequent verification — 2026-12-11

MAN-01.04 isolated Chromium closure checks passed keyboard focus and accessible
names, cancellation and secret clearing, and a committed-but-response-lost
creation reconciled through directory/detail navigation without resubmission.
The separate employee first-login and password-change browser journey also
passed. Independent test/browser review found no further blocking finding in
those amendments. Screen-reader speech remains untested. See the MAN-01.04
report for evidence and the development recovery/launcher blocker. Prior
historical results below remain unchanged; manual acceptance is not claimed.

## Reviewer-confirmed manual results — MAN-01.04 input

The reviewer confirmed seven directory scenarios: exact search, partial search,
no-result search, clearing filters, active and inactive filtering, and restoration
of directory context. This is the reviewer's reported manual evidence; it does not
by itself close other outstanding automated verification or record full acceptance.
See [MAN-01.04](MAN-01.04-ACCOUNT-CREATION-REFINEMENTS.md) for subsequent affected
checks and refinements; prior evidence below remains historical.

MAN-01.04 isolated Chromium subsequently exercised 53-account pagination,
identical/distinct names, combined account/enrollment/security states, loading,
empty and injected-error states, one keyboard Tab transition and desktop/375px
RTL layout. This does not claim exhaustive keyboard or screen-reader coverage.

Status: implementation in review; manual acceptance pending. The existing MAN-01 dashboard, business permissions, account/credential data and recovery restrictions remain outside this change.

Design: retain the existing navy `#112d43`, blue `#245c86`, teal `#146b65`, neutral `#f3f6f8`, white surface and local Vazirmatn. Right-aligned Persian layout uses a collapsible user group, compact table and distinct directory/create/detail views. Compared with adding another panel to the existing long form, the separate creation view reduces competing actions and preserves the established industrial shell.

Implemented: collapsible user group; dedicated creation and selected-user detail pages; directory search, status filter, clear action, page navigation and session-scoped return context; displayed-row count with an explicit unavailable filtered total; separate account/enrollment/security states; current-account marker by account ID; isolated identifiers; explicit detail action; loading/empty/error states; compact responsive controls. Creation retains confirmation, person-ID advanced settings and the pending-custodian outcome; no secret is set. Selected-user lookup uses the existing exact-username API and retains recovery request and audit behavior; directory search provides the entry point after an uncertain creation response.

Changed files: `apps/backend/src/operator/administrator-portal.ts`, `administration.ts`, `styles.css`, and targeted `tools/test/man0103-chromium.mjs`. No API, schema, security policy or dependencies were changed.

Verification: pinned Node24.21 TypeScript build and focused ESLint passed; `git diff --check` passed with pre-existing line-ending notices. UI/UX skill inventory verification passed 75 files. Actual Chrome158 with disposable PostgreSQL18.6 passed directory/create separation, filter clear and return context, selected-user lookup, pending-account confirmation, RTL and 375px reflow. The first browser run failed because the test selected a missing explicit submit attribute; the control was given semantic `type=submit` and the final two runs passed. The isolated browser/DB harness reported successful cleanup. Port56310 had no listener at final check; no existing development database was reset or reseeded.

Independent static frontend/security review identified separate-state, identifier isolation and creation-feedback fixes, which were applied. No claims are made for unexecuted screen-reader testing, failure injection, full keyboard navigation, 50+ account pagination, or all requested distinct/identical names and state combinations. Filtered total counts are unavailable from the existing API; displayed count and continuation are explicitly labeled. Required broader independent review and complete acceptance verification remain open until those cases are exercised; readiness for manual reviewer verification is therefore **partial**, with no human acceptance claimed.

Final review also identified a person-ID reset ordering defect on consecutive account creation. The order was fixed and two successive synthetic accounts were confirmed persisted in isolated PostgreSQL through actual Chromium. An intermediate retry placed the database assertion before the second submission and failed; the corrected test order passed. No development data was used for this regression.

No commit, push or UAT-06.
