---
id: SEC-ID-001
title: Session and Identity Policy Labels
phase: 06-security-rbac-audit
status: in_review
version: 0.3.0
owners: [security-architect]
depends_on: [SEC-RBAC-001, SEC-THREAT-001, APR-007, APR-008]
last_reviewed: 2026-10-04
approval: null
supersedes: null
---

# Session and Identity Policy Labels

## MAN-01.06A Owner amendment

An account holds at most one distinct human role, with multiple valid scopes of
that role and temporarily roleless setup allowed. Role replacement must be
atomic, remove incompatible dependencies, revoke sessions and preserve audit
attribution and last-administrator protections. Historical multi-role and
planning-disposition arrangements are superseded; existing conflicts require
explicit Owner mapping before migration.

## MAN-01.04B Owner amendment

The minimum is six Unicode code points for administrator-issued initial
passwords and all employee password changes, including mandatory first change.
The existing 128-byte maximum, scrypt hashing, first-change same-password
rejection, authorization gate and session revocation remain. This lowers
resistance to guessing; comprehensive security review remains scheduled for
UAT-23. The 15-character personal-password statements below are historical.

## MAN-01.04A Owner amendment — 2026-12-11

Usernames are trimmed, limited to 64 ASCII characters consisting of English
letters, digits and `. _ - ( ) *`, and matched case-insensitively while retaining
display case. Incompatible existing records must be reported and must not be
silently renamed. Persian display-name searches remain available. New accounts
may use an administrator-issued initial password of at least six characters;
the employee's personal password continues to require at least 15 code points.
The forced first change, authorization gate and accepted initial-secret handoff
risk remain in force. See the [MAN-01.04 report](../uat/manual/MAN-01.04-ACCOUNT-CREATION-REFINEMENTS.md)
for migration and verification status.

## MAN-01.04 Owner amendment — 2026-12-11

For new accounts only, the Owner explicitly replaces independent-custodian
enrollment with an administrator-defined initial password personally delivered
to the employee. The account is enabled with mandatory first password change,
receives no automatic role or scope, and uses a server-generated immutable person
UUID. Existing pending enrollments are unchanged. Password recovery remains under
the independent-custodian restriction below. The Owner acknowledged that an
administrator who knows the initial secret can complete first login as that user;
the forced-change step alone cannot independently verify the employee's identity.
See [MAN-01.04](../uat/manual/MAN-01.04-ACCOUNT-CREATION-REFINEMENTS.md) for the
implementation and actual verification status.

## MAN-01-FR-001 amendment — 2026-12-10

The Owner-approved Application Administrator scope supersedes earlier deferrals
for directory/profile/username editing, enrolled-account activation and lock state,
session visibility/termination and forced personal password change. Stable person
and account identifiers preserve historical attribution when names change. Existing
password bounds, cookie/CSRF protection and absolute/idle session limits remain.
Lock/deactivation/forced change revoke sessions; forced-change sessions can change
their own password and log out, but cannot administer or execute business actions.

Owner clarification requires an independent authorized custodian for both initial
activation and password recovery. The administrator may initiate a logged request,
but may not choose the employee's personal password or receive activation secrets.
New records are disabled and pending enrollment; normal activation cannot bypass
that flag. Credential-setting reset is denied. Requests return an explicit blocked
status until the custodian is designated and securely provisioned. Future delivery
must verify identity before issuing securely generated, single-use, time-limited
codes exclusively through that custodian; employees choose their passwords and
recovery revokes existing sessions. No active token issuance/redemption mechanism
or invented custodian is part of this delivery. See [current evidence and limits](../uat/manual/MAN-01-FR-001-ADMINISTRATOR-PORTAL.md).

APR-008 remains historical structure approval; generic issuer/principal/replay
rules are a delegated ADR-0011/0012 revision, not human baseline approval.

Required identity properties for a Phase 05 command. These are labels,
not a session library, password product, MFA vendor, or equipment
protocol (OQ-018, OQ-011).

Current scope is authorized by APR-019. [ADR-0014](../00-governance/adrs/ADR-0014-local-identity-authorization.md)
and the [Identity implementation record](../12-implementation-planning/IDENTITY_AUTHORIZATION_IMPLEMENTATION_STATUS.md)
select local personal accounts, native scrypt and revocable PostgreSQL bearer
sessions. Earlier label-era technology deferrals are superseded for this bounded
delivery; real ACT assignments, equipment identity and MFA remain later inputs.

## Identity record (logical)

A backend-authenticated principal must resolve to:

| Field | Rule |
| --- | --- |
| `actor_identity` | Stable person or service identity; not a display name |
| `actor_role` | Exactly one current `ACT-*` for the command |
| `temporary` | If true → `GUARD_ACTOR` |
| `customer_scope` | Required on customer-bearing commands and queries |
| `site_scope` | One recorded legal entity/principal site (OQ-013); trusted scope, no invented second site |
| `device_identity` | Optional commander for weighbridge/printer; OQ-011 |

UI cookies, local storage, or a hidden form field are not this record.

## Session (label only)

`Session` means: the backend can re-bind `actor_identity` on every
command without trusting the client’s claimed role. Idle time, absolute
lifetime and store are frozen by ADR-0014: 30-minute idle, 8-hour absolute,
digest-only opaque bearer sessions. No invented password rotation/MFA policy.

A replay of the same `idempotency_key` does not require a new session.
It still requires a currently authenticated principal.

ADR-0011 binds trusted immutable issuer+subject to the installation/authority/key
outcome; principal is not another uniqueness namespace. Another principal's
same-key attempt is nondisclosing conflict, never independent execution. Current
command/target/customer/result authorization is evaluated again after key-lock
wait before execution/disclosure. That is the authorization decision point;
revocation committed earlier denies, later revocation applies to subsequent
attempts. Creating a resource once does not grant perpetual replay disclosure.
Body identity/role/scope is not authority; test identity adapters are not included
in production composition. Identity/session mechanism is now ADR-0014; real ACT
assignments remain later operational inputs. Command transaction account/session
locks serialize current grants/revocation until outcome commit; owner policy
receives that same opaque transaction for target/disclosure checks.

## Password and MFA (labels only)

| Label | Meaning | Open |
| --- | --- | --- |
| `PasswordPolicy` | Personal account; ADR-0014 technical minimum15 code points/maximum128 UTF8 bytes | No invented password expiry days |
| `SecondFactor` | Sensitive SoD commands may later require a second factor | Product and who must enroll stay OQ-018 / OQ-019 |
| `SharedTerminal` | Shop-floor terminal may be shared; the operator identity is still required per command | Device join protocol OQ-011 |

ADR-0014 selects native scrypt without new packages. TOTP, WebAuthn, federation,
MFA/recovery products remain outside this delivery; do not add them speculatively.

## Equipment identity

A weighbridge or barcode printer is a commander. It may supply a
device identity into the Goods Receipt bound request/receipt natural identity
(OQ-011). It
must not write Ledger. When the device is down, the fallback is a
human `ACT-*` command with a new documented reason, not a silent
bypass.

## Service principals

`ACT-IPS` is a system actor, not a logged-in human. A later worker
that retries a command uses the original commander’s identity and the
same idempotency key. The worker process identity is not a substitute
second human for SoD.

## Must not decide here

- JWT, session cookie, or reverse-proxy auth
- Directory or identity-provider product
- MFA mandate list
- Password length or rotation days

## Earlier station-account preference is superseded (`2026-09-30`)

The 2026-09-23 text below preferred a station account. The later factory
clarification **supersedes** that preference:

- There is no shared Station account.
- Each operator has a personal account.
- Attributable activity uses that personal identity.
- Station is not a user. One person may work at more than one Station.
- A shared **terminal** may still exist. The account used on it is personal.
- `ACT-*` permissions are not changed.
- Operator login and logout are recorded. That is factory evidence. It
  does not choose a session product, and it does not make login the same
  event as Station Entry. Mr. Ghaffari's account responsibility is not a
  super-admin permission.
- QC, SoD, reversal, and cutover are not remapped onto a station account,
  because that account does not exist in the factory evidence.

## Historical factory preference (FACT-05, `2026-09-23`) — superseded

The live rules in the sections above were not rewritten by the 2026-09-23
note. `actor_identity` remains a stable person or service identity.
`SharedTerminal` still allows a shared device and still requires operator
identity per command. `PasswordPolicy` still says a human principal is not
a shared shop password.

The 2026-09-23 meeting preferred ordinary execution on the account
associated with the station. That preference conflicted with per-command
human identity. The 2026-09-30 clarification removes the conflict on this
point: personal accounts are required. Do not implement shared station
passwords.
