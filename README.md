# Foolad Navardkaran ERP/MES

**Factory operations and material traceability for steel processing.**

Navardkaran ERP/MES connects purchasing, warehouse, sales and production work for Foolad Navardkaran (شرکت فولاد نوردکاران). It combines business records with shop-floor execution and material genealogy so authorized staff can follow physical material through the factory. This is a factory-specific modular application and architecture repository, not a general-purpose ERP product. Its records include both implemented software and future design; their approval and acceptance statuses differ.

## Contents

- [Overview](#overview)
- [Capabilities and workflow](#capabilities-and-workflow)
- [Architecture](#architecture)
- [Technology stack](#technology-stack)
- [Repository structure](#repository-structure)
- [Getting started](#getting-started)
  - [Foundation developer workflow](#foundation-developer-workflow)
  - [Start an existing environment](#start-an-existing-environment)
  - [Configuration](#configuration)
- [Developer workflow](#developer-workflow)
- [Testing and acceptance](#testing-and-acceptance)
- [Security and data integrity](#security-and-data-integrity)
- [User interface](#user-interface)
- [Documentation](#documentation)
- [Status and scope](#status-and-scope)
- [Deployment and operations](#deployment-and-operations)
- [Contributing and governance](#contributing-and-governance)
- [License and support](#license-and-support)

## Overview

The application supports the flow of steel material from purchasing and receiving into inventory, through customer demand and production, and onward to dispatch. It is intended for staff working in purchasing, warehouse, sales, production, management and administration, using personal accounts and role-scoped workspaces. The design emphasizes exact material quantities, accountable operations and traceability across module boundaries.

## Capabilities and workflow

The repository contains the following bounded capabilities; availability to an individual depends on their current grants, configuration and the deployed revision. A capability's presence does not imply unrestricted factory acceptance. Consult the [UAT tracker](docs/uat/UAT-00-MASTER-TRACKER.md) for current restrictions.

| Area | Delivered or recorded scope |
| --- | --- |
| Identity and catalogues | Personal accounts, role grants and administration; shared purchasing catalogues and operational purchase orders. |
| Purchasing and receiving | Purchase records and order-based receipt of actual units, including arrival evidence and inventory readback. |
| Inventory and sales | Material units, balances and ledger; sales orders, inventory discovery and reservations. |
| Production | Planning, station-based execution, material consumption, outputs, residual and scrap workflows. Internal coil-to-sheet conversion has scoped UAT acceptance. |
| Shipping | Packaging, shipment and dispatch records; dispatch is distinct from delivery confirmation. |
| Finance | Evidence of an already-issued invoice linked to sales; monetary calculations, payment allocation and external accounting are deferred. |
| Traceability | Read-only genealogy and related source references, subject to authorization; formal P5c Owner acceptance remains pending in its delivery record. |

The diagram is a conceptual overview of supported paths, not a claim that every step is fully accepted. Final weighing for the broader production and mixed-fulfillment scope is an uncommitted candidate blocked pending verification and Owner acceptance.

```mermaid
flowchart LR
    P[Purchasing] --> R[Receiving] --> I[Inventory]
    S[Sales order] --> A[Fulfillment assessment]
    I --> A
    A -->|Stock fulfillment| K[Packaging and shipment]
    A -->|Production fulfillment| M[Production and material outputs]
    I --> M
    M --> I
    K --> D[Dispatch]
    S -.-> F[Issued invoice evidence]
```

The diagram does not prescribe when an invoice is issued. See the [module ownership matrix](docs/02-domain-business-architecture/MODULE_OWNERSHIP_MATRIX.md) and [UAT tracker](docs/uat/UAT-00-MASTER-TRACKER.md) for detailed boundaries and status.

## Architecture

The system is a **modular monolith**: domain modules own their writes and interact through published contracts, with a single Node.js backend and a native browser interface. PostgreSQL is the transactional system of record. Direct parameterized SQL and explicit transactions preserve owner boundaries and atomic business bundles. Inventory posting belongs to ACT-IPS; the ledger is authoritative, balances are rebuildable, kilograms are authoritative and negative stock is prohibited. Genealogy connects recorded material sources and transformations.

The HTTP host provides browser and API routes. Personal identity, current role and customer scope are enforced on the server; durable command outcomes and audit records support accountable operations and recovery. Architecture decisions and domain ownership are documented in the [decision register](docs/00-governance/registers/DECISIONS.md), [dependency map](docs/05-application-api-architecture/MODULE_DEPENDENCY_MAP.md) and [ownership matrix](docs/02-domain-business-architecture/MODULE_OWNERSHIP_MATRIX.md).

```mermaid
flowchart TB
    U[Persian RTL browser] --> H[Node.js HTTP host]
    H --> ID[Identity and authorization]
    H --> MOD[Procurement · Sales · Inventory · Production · Shipping · Finance · Genealogy]
    MOD --> PORT[Owner contracts and inventory posting]
    ID --> DB[(PostgreSQL)]
    PORT --> DB
    MOD --> DB
```

## Technology stack

Versions below are the repository's pins, not a claim about upstream support or deployment status. See the [technical freeze](docs/12-implementation-planning/TECHNICAL_FREEZE.md) and manifests for details.

| Technology | Purpose | Pin |
| --- | --- | --- |
| Windows | Development and validation platform | Windows-only policy |
| Node.js / npm | Runtime and workspace package management | 24.21.0 / 11.19.0 |
| TypeScript | Application and build | 6.0.3 |
| PostgreSQL / pg | Transactional database / driver | 18.6 / 8.23.1 |
| Node test runner | Unit and integration tests | Bundled with Node |
| ESLint / Prettier | Linting / formatting | 10.12.0 / 3.9.9 |
| GitHub Actions | Windows static and unit checks | [Workflow](.github/workflows/verify.yml) |

## Repository structure

```text
apps/backend/             HTTP host, domain modules, browser UI and tests
packages/shared-kernel/   Shared contracts and infrastructure primitives
database/migrations/      Ordered SQL migrations
docs/                     Architecture, governance, delivery and UAT records
tools/                    Build, database and test tooling
.github/workflows/        CI workflow
```

## Getting started

### Foundation developer workflow

Use Windows with PowerShell, Node.js 24.21.0, npm 11.19.0 and PostgreSQL 18.6 configured with UTF-8. Install the pinned tools through your organization's approved process. Clone the configured repository and enter it:

```powershell
git clone https://github.com/sohrab-phd/ERP.git
Set-Location ERP
npm.cmd ci
npm.cmd run preflight
npm.cmd run build
```

For a **new, empty development database**, provision separate restricted migration-owner and runtime logins; the migration owner owns DDL and the runtime login must not own the database or have administrative privileges. Use a separate, explicitly acknowledged disposable database and roles for integration tests. The [foundation implementation report](docs/12-implementation-planning/SLICE_ENVELOPE_IMPLEMENTATION_REPORT.md) and [technical freeze](docs/12-implementation-planning/TECHNICAL_FREEZE.md) describe the role and database constraints. Current runtime grants must match the migrated revision; see [runtime grant definitions](tools/db/runtime-grants.mjs). Arrange the grants with the local database administrator.

Copy the template to an ignored local file only if one does not already exist, then edit it with your local settings. It is a template: its migration URL points at a test database and must be changed to the **development** migration-owner connection before migrating development. Never replace an existing environment file or use production data for this setup.

```powershell
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

Set `NODE_ENV=development`, the separate development `DATABASE_URL` and `MIGRATION_DATABASE_URL`, and a stable installation UUID. Configure browser settings as described below. Node does not load `.env.local` automatically. After reviewing the target and migration plan, run:

```powershell
node --env-file=.env.local tools/db/migrate.mjs --dry-run
node --env-file=.env.local tools/db/migrate.mjs
```

Provision a personal account through the approved administration/bootstrap procedure for the installation; application startup does not create a default administrator. See the [administrator portal record](docs/uat/manual/MAN-01-FR-001-ADMINISTRATOR-PORTAL.md) and [demo delivery record](docs/12-implementation-planning/FACTORY_DEMO_DELIVERY.md) for the applicable prerequisites. Do not use synthetic demo accounts as production identities.

### Start an existing environment

Use the existing development configuration and database; do not reset or reseed them. Rebuild after source changes, then start the process:

```powershell
npm.cmd run build
node --env-file=.env.local apps/backend/dist/src/main.js
```

With the default local host and port, open [the browser workspace](http://127.0.0.1:3000/) when browser mode is configured. [Liveness](http://127.0.0.1:3000/health/live) and [readiness](http://127.0.0.1:3000/health/ready) are available on the same host; readiness checks the database. Use the configured host and port if different. Stop the foreground process with Ctrl+C. A successful readiness response does not establish business or deployment acceptance.

### Configuration

Keep secrets in the ignored `.env.local` or a secure environment; do not commit or print them. The template contains placeholders, not credentials.

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | Required environment: `development`, `test` or `production`. |
| `DATABASE_URL` | Required restricted runtime database connection. |
| `MIGRATION_DATABASE_URL` | Separate migration-owner connection, used by migration tooling. |
| `INSTALLATION_ID` | Required stable installation UUID; use the actual installation identity. |
| `HOST`, `PORT`, `LOG_LEVEL` | Optional host, port and logging settings; defaults are loopback, port 3000 and `info`. |
| `BROWSER_ORIGIN`, `BROWSER_SESSION_SECRET` | Both required to enable browser mode. Use the matching loopback origin for development and a securely generated random base64url secret of at least 32 bytes. Keep the secret stable across restarts. |
| `BROWSER_RECEIVING_LOCATION_ID`, `BROWSER_RECEIVING_LOCATION_LABEL` | Optional pair identifying the actual configured receiving location; required for receiving entry. Do not invent factory locations. |
| `TEST_DATABASE_URL`, `TEST_DATABASE_ACK` | Dedicated disposable integration-test connection and explicit database acknowledgement. |
| `COMMAND_ADMISSION_RECONCILED` | Admission/recovery control; follow the [technical freeze](docs/12-implementation-planning/TECHNICAL_FREEZE.md) and recovery procedure instead of setting it blindly. |

<a name="p2-warehouse-receiving-browser-workflow--in-review"></a>
The [P2 receiving record](docs/12-implementation-planning/P2_IMPLEMENTATION_STATUS.md) describes the receiving workflow and its boundaries; its historical status language must be read alongside the [current scope](docs/00-governance/CURRENT_PHASE.md).

## Developer workflow

Run commands from the repository root using PowerShell. `npm.cmd run start` starts the built backend when environment variables are already set in the process; the explicit `--env-file` form above loads a local file. The migration commands above deliberately select that file too.

| Command | Purpose |
| --- | --- |
| `npm.cmd run preflight` | Check the pinned environment. |
| `npm.cmd run build` / `npm.cmd run typecheck` | Compile and copy browser assets / type-check project references. |
| `npm.cmd run lint` / `npm.cmd run format:check` | Check lint and formatting. |
| `npm.cmd run boundaries` | Check module/import boundaries. |
| `npm.cmd run test:unit` | Run registered unit tests. |
| `npm.cmd run test:integration` | Run registered real-PostgreSQL integration tests with the required test environment. |
| `npm.cmd run verify` | Run the repository's combined checks, including integration tests. |
| `npm.cmd run migrate -- --dry-run` / `npm.cmd run migrate` | Inspect / apply migrations using the configured migration environment. |

Integration test setup is intentionally separate: its reset tooling can remove schemas in the dedicated acknowledged test database. Read the [development workflow](docs/12-implementation-planning/DEVELOPMENT_WORKFLOW.md) and [test strategy](docs/07-testing-quality-architecture/TEST_STRATEGY.md) before running it. Browser verification uses task-specific runners under `tools/test/`; consult the relevant UAT record for the appropriate runner and prerequisites. Do not run demo provisioning or database reset as routine startup.

## Testing and acceptance

The project uses unit tests, real PostgreSQL integration tests, authorization and API checks, and targeted Chromium journeys. Transaction, concurrency, recovery and database invariants require real PostgreSQL rather than a database mock. The Windows [CI workflow](.github/workflows/verify.yml) runs dependency audit, static checks, type checking and unit tests; database integration remains a local Windows requirement. See the [test strategy](docs/07-testing-quality-architecture/TEST_STRATEGY.md).

Automated evidence, independent engineering/security review, Owner software acceptance, factory UAT and deployment acceptance are distinct decisions. The [UAT master tracker](docs/uat/UAT-00-MASTER-TRACKER.md) records current scoped acceptances, failures and carry-forwards; historical passing results are not a claim that the present working tree passes.

## Security and data integrity

Personal accounts, server-side authorization, current grants and customer isolation protect role-scoped operations. Session handling and audit/security events support accountability. Transactions and owner ports protect cross-module changes; only ACT-IPS posts inventory, and recorded material lineage supports traceability. Avoid committing credentials, customer data, payloads or sensitive evidence. See [security architecture](docs/06-security-rbac-audit/README.md) and [security verification](docs/06-security-rbac-audit/SECURITY_VERIFICATION.md) for requirements and scope.

## User interface

The native browser interface uses Persian and right-to-left layouts, with role-specific navigation and workspaces for factory users. Production and planning workflows include touch-oriented controls; shared Jalali date selection appears in relevant forms. Visibility and operations depend on the user's grants and current implementation. See the [role workspace architecture](docs/12-implementation-planning/ROLE_WORKSPACE_UI_ARCHITECTURE.md) and the relevant [UAT record](docs/uat/UAT-00-MASTER-TRACKER.md) for verified journeys and limitations.

## Documentation

| Purpose | Entry point |
| --- | --- |
| Complete index and current authority | [Documentation index](docs/INDEX.md), [current phase](docs/00-governance/CURRENT_PHASE.md) |
| Business domains and invariants | [Domain architecture](docs/02-domain-business-architecture/README.md), [state machines and invariants](docs/03-state-machines-invariants/README.md) |
| API and module contracts | [API envelope](docs/05-application-api-architecture/API_ENVELOPE.md), [command catalogue](docs/05-application-api-architecture/COMMAND_CATALOGUE.md), [query catalogue](docs/05-application-api-architecture/QUERY_CATALOGUE.md) |
| Development and roadmap | [Development workflow](docs/12-implementation-planning/DEVELOPMENT_WORKFLOW.md), [implementation backlog](docs/12-implementation-planning/IMPLEMENTATION_BACKLOG.md) |
| Verification | [Test strategy](docs/07-testing-quality-architecture/TEST_STRATEGY.md), [UAT master tracker](docs/uat/UAT-00-MASTER-TRACKER.md) |
| Operations | [Deployment topology](docs/08-integration-deployment/DEPLOYMENT_TOPOLOGY.md), [backup and recovery](docs/08-integration-deployment/BACKUP_AND_RECOVERY.md) |

Some architecture and operational documents describe designs or historical decisions; verify their status against the latest current-scope and delivery records before treating them as operational instructions.

## Status and scope

Several backend and browser slices have recorded software acceptance, including P5a planning. Other work has scoped acceptance or remains under verification. P5b formal software acceptance and P5c formal Owner acceptance remain open in their respective records. UAT-17 final weighing includes uncommitted implementation and is blocked for complete scope; the tracker also records outstanding UAT limitations and failing baseline checks. Consult the [tracker](docs/uat/UAT-00-MASTER-TRACKER.md) and [backlog](docs/12-implementation-planning/IMPLEMENTATION_BACKLOG.md) for the current evidence rather than inferring status from code or older summaries.

Quality control and portal ordering are outside the MVP. Broader finance, factory acceptance, operational recovery arrangements and production rollout remain separate work. No overall completion percentage, factory-wide acceptance or production readiness is implied.

## Deployment and operations

Local development and the recorded Windows demonstration are distinct from approved production deployment. The [demo delivery record](docs/12-implementation-planning/FACTORY_DEMO_DELIVERY.md) describes the documented demonstration and its qualification limits. Production deployment, TLS, backup and recovery require separately approved operational procedures and prerequisites; the [administrator record](docs/uat/manual/MAN-01-FR-001-ADMINISTRATOR-PORTAL.md) records outstanding custodian and provider requirements. Consult the [deployment](docs/08-integration-deployment/DEPLOYMENT_TOPOLOGY.md) and [recovery](docs/08-integration-deployment/BACKUP_AND_RECOVERY.md) documents as architecture references, not proof of an available production service.

## Contributing and governance

Follow [AGENTS.md](AGENTS.md), the [current Owner scope](docs/00-governance/CURRENT_PHASE.md) and the [development workflow](docs/12-implementation-planning/DEVELOPMENT_WORKFLOW.md). Meaningful changes proceed through bounded design, implementation, relevant tests, independent engineering and security review, acceptance and documentation. Preserve module ownership and accepted factory rules, use exact dependency pins, review the final diff and create coherent local commits after acceptance. Remote pushes, deployment and factory operations require the applicable Owner authorization. This repository does not state a public contribution policy.

## License and support

No root license, support policy or public issue-reporting commitment is established in the repository. Confirm usage and support arrangements with the Project Owner.
