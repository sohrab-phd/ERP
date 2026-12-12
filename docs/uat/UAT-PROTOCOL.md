# UAT protocol

- Follow AGENTS.md, approved requirements, and existing architecture.
- Inspect only relevant files, dependencies, and existing tests.
- Use isolated development/test data; preserve existing data and user changes.
- Reuse existing tests and fixtures. Add tests only for meaningful coverage gaps or confirmed defects.
- Cover applicable positive, negative, boundary, and state-transition scenarios without redundant combinations.
- Prefer parameterized tests where appropriate.
- Execute actual tests, fix root causes, and verify fixes through targeted regression testing.
- Do not weaken assertions, bypass validations, or expand the approved scope.
- Avoid unrelated refactoring, unnecessary dependencies, and repetitive full-suite executions.
- Never expose credentials or secrets.
- Do not commit or push without authorization.
- Mark a suite PASS only when all mandatory applicable tests pass and no confirmed in-scope defects remain. Report blocked or unexecuted tests explicitly.
- Keep reports concise, evidence-based, and free of duplicated logs.
- Stop after the assigned suite and await reviewer acceptance.
