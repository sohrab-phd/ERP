# Pre-demo development checkpoint

The source checkpoint for the revised demo is
`d0e8e604b0af26e647b5d9edc69ba12a4a2b8cec`
(`chore(checkpoint): preserve accepted ERP state before factory demo`).
It contains the accepted P5a Planning workspace and P4a–P4d capabilities.
This commit is the baseline for the local `codex/demo-p5b-integrated-ui` branch.

Build and test on Windows with Node 24.21.0, npm 11.19.0, and the dedicated
PostgreSQL 18.6 test database. The baseline migration is
`0019_inventory_visibility_indexes.sql`. Use the repository's
[developer workflow](../../README.md#developer-workflow)
to reproduce the environment.

The demo extends receipt, Inventory, Sales, and Planning through actual
production execution. Current scenario evidence and remaining validation
are in the [P5b implementation backlog](../12-implementation-planning/IMPLEMENTATION_BACKLOG.md#p5b-implementation-and-rehearsal-evidence--2026-11-22).
The original Pilot roadmap remains in that backlog. P5c and further expansion
require explicit Owner direction after the demo.
