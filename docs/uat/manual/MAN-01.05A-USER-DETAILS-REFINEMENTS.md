# MAN-01.05A — User details and access management

Status: implemented and verified as described below; manual acceptance is not
claimed. The Owner confirmed MAN-01.04B manual password regression 5/5, completing
30/30 MAN-01.04 manual checks under the respective reviewed policies.

Scope: improve the organizational administrator's user-details workflow without
changing authorization, account-state transitions, password policy or blocked
recovery. Stable identities, audit attribution, explicit confirmations, session
controls and protection against loss of the last usable administrator remain
invariants. Catalog-backed choices must be revalidated at submission and existing
inactive assignments must remain visible and manageable.

Planning residual-disposition authority is an explicit, optional ACT-PLAN grant
for a particular customer. When a production operation is completed with
residuals or scrap, the completing individual also needs ACT-OP and this explicit
same-customer permission. It records authority to classify the leftover material;
it is not a separate role or a second-person approval. Without leftovers this
extra authority is not required. See [role matrix](../../06-security-rbac-audit/ROLE_PERMISSION_MATRIX.md)
and [production implementation](../../12-implementation-planning/SLICE_MAKE_IMPLEMENTATION_STATUS.md).

The details page now has a factual account summary and profile, access, account
security, and sessions/activity tabs. Profile editing is explicit, guarded against
unsaved navigation and confirmed before saving. Existing grants and station
assignments remain visible and revocable, including inconsistent station grants;
new assignments require explicit role/scope selection and refreshed catalogs.
Security actions retain confirmations and blocked custodian-dependent recovery;
detailed history is loaded on demand. A duplicate role/scope is not treated as an
edit: the interface explains that the existing grant must first be revoked.

Scope means the authority associated with a role grant: organizational scope is
limited to operations that role actually permits, while customer scope limits a
grant to the chosen customer. Individual operations still enforce their own
authorization. Station assignment requires an applicable customer-scoped ACT-OP
grant. Role options come from identity's predefined `humanRoles`; station keys
come from the production contract catalog injected into identity and are
revalidated server-side. The database currently fixes allowed role/station keys
and provides no active/inactive catalog. Dynamic status changes or new station
keys therefore require an approved coordinated schema/configuration change; no
status has been invented here.

Targeted isolated PostgreSQL catalog tests passed, including denial of stale
station additions and visibility/removal of a persisted assignment excluded from
the current catalog (`artifacts/tests/man01-verification/1797020765428-integration/integration.log`).
Account security and session regression passed 8/8
(`artifacts/tests/man01-verification/1797021162372-integration/integration.log`).
Isolated Chromium 158 verified desktop/narrow tabs, profile correction and
uniqueness, unsaved protection, explicit role/scope and planning controls, actual
role and inconsistent-station removal, and catalog unavailability
(`artifacts/tests/man01-verification/1797021166089-browser/browser.log`). Sensitive
actions were verified in the database regression, not exercised by that browser
test. Desktop and mobile screenshots are under `artifacts/tests/man0105a-details/`.
The pinned build and UI skill verifier passed; independent engineering/security
and UX review identified and re-reviewed fixes for profile validation, dirty
lookup and duplicate-grant feedback. No existing development data was reset or
reseeded; no commit, push or manual acceptance occurred.
