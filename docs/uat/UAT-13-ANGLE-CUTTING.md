# UAT-13 — Angle Cutting

**OWNER ACCEPTED within the assessed scope; unrestricted UAT-13 remains BLOCKED.**
The Owner authorizes proceeding to UAT-14. No new execution or manual UAT is claimed.
Baseline: `d37aef8db617ba05f32a89557cf71bde755ce812`, with the subsequently
documented UAT-11B development deployment and focused verification.

## Requirements and evidence mapping

The factory identifies an angle/shear station and says the Production Manager
defines each order's route; a station can be skipped. Operators use personal
accounts, declare completion, and the manager refers the next stage. Station
entry and forwarding times are to be visible, but their complete mapping remains
open. See [OQ-003](../00-governance/team-answers/OQ-003.md). The latest
[Owner decision](../00-governance/registers/DECISIONS.md#uat-11b--station-identity-independent-of-task-behavior)
supersedes any requirement to classify new stations by operation: stations have
configurable identities, and PROCESS or TRANSFORM behavior belongs to the instruction. The manager judges
machine suitability. No approved angle-specific mechanical behavior, capacity,
recipe, tolerance, required dimension or dedicated workspace was identified in
the relevant canonical evidence. A station name alone is not such a requirement.

| Applicable requirement | Reused evidence and limit |
| --- | --- |
| Administrator controls station configuration and operator eligibility; manager controls responsibility; operator uses a personal account. | [UAT-10](UAT-10-GENERAL-OPERATOR.md), [UAT-11A](UAT-11A-EXECUTION-PLAN.md) and [UAT-11B](UAT-11B-STATION-AGNOSTIC.md) cover bounded grants, assignments, cross-station denial and operator entry, including configured unclassified stations. They are not a complete authorization or independent-review pass. |
| Manager defines the order-specific station sequence; operators work from instructions. | UAT-11B's deployment follow-up selected an isolated order in Chromium and saved two arbitrarily named unclassified stations in sequence; the authoritative read returned that sequence. UAT-11B also exercised PROCESS and TRANSFORM instructions. This does not establish an angle-specific factory recipe or specification. |
| Completion does not automatically refer a successor; the manager explicitly dispatches it; parallel branches remain independent. | [UAT-09](UAT-09-PRODUCTION-PLANNING.md) covers bounded dispatch, parallel paths and a Chromium manager-dispatch journey. UAT-11B covers a saved browser-authored route, completion, pending queue and explicit dispatch through the command/HTTP harness. Branch, installation-isolation and timestamp limitations recorded in UAT-09 remain open. |
| Where the instruction transforms material, measured results preserve exact mass balance, inventory and genealogy; PROCESS does not imply a transformation. | [UAT-11](UAT-11-PUNCH.md), [UAT-12](UAT-12-GUILLOTINE.md) and UAT-11B contain scoped measured TRANSFORM, PROCESS, rejection, ledger reconciliation and forward/backward genealogy evidence. The UAT-12 measurements are synthetic coil-to-sheet data, not evidence of an angle-specific material or cutting procedure. Full quantity/dimension boundaries, residual/scrap disposition and factory specifications remain unverified. |
| Cut pieces and associated order scrap are traceable using the order code; tiny pieces need not each receive a unit identity. | This approved factory requirement is recorded in [OQ-004](../00-governance/team-answers/OQ-004.md). Prior source/output genealogy and visible order-reference evidence is partial; complete order-code traceability for every applicable piece and associated scrap has **not** been established. The exact order-code identity and its relationship to inventory identity remain open. Do not mark this requirement passed or invent the code. |

No additional test was run: the approved station-agnostic workflow has relevant
prior evidence, while the outstanding order-code and factory-specific questions
cannot be closed by repeating a synthetic station scenario or inventing a rule.
The physical angle/shear station's actual inputs, instructions, outputs,
measurements, quantities and any further operational requirements remain to be
confirmed with the factory and Owner. Their absence is a requirements/coverage
limitation, not proof of an angle-specific product defect. OQ-003 and
[OQ-009](../00-governance/team-answers/OQ-009.md) remain treating in their
unresolved branches; residual versus scrap remains a human decision under the
recorded Owner policy.

## Scoped acceptance and progression

The Owner accepts the mapped shared evidence within this assessment's scope; this
does not establish an angle-specific end-to-end pass, factory
usability, unrestricted acceptance or a new independent engineering, security,
database or UX review. Existing UAT-06–08 blocks and UAT-09–12, UAT-11A/11B and
UAT-23 limitations remain unchanged, including order-code traceability, broader
validation and security/isolation, performance, wide-device and review gaps.

The Owner authorizes UAT-14 — Production Management and Exceptions. Carry the
unverified order-code traceability of cut pieces and associated scrap forward to
UAT-15 — Residual and Scrap and UAT-22 — Traceability, as applicable; the requirement
also remains open here. UAT-14 should address its own approved management and
exception requirements. This authorization does not close UAT-13's unresolved
requirements or accept unverified outcomes. The assessment involved no development
data changes, deployment, product changes or manual UAT. No push is authorized.
