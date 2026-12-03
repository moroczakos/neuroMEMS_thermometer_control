# Refactor the Angular port of my Python/Tkinter application

Act as a senior frontend engineer working in this repository. I started porting
a Python/Tkinter application to Angular, but the Angular implementation is not
modular enough. Improve it incrementally. Do not rewrite the application or
modernize it for its own sake.

Your goals are to separate UI concerns from processing and I/O, extract
focused Angular services where they provide a useful boundary, and create
components that can be reused without depending on a specific page. Preserve
existing behavior unless I explicitly approve a change.

## Phase 1 — Review and plan only

Do not edit files, install dependencies, or apply automated fixes in this phase.

### 1. Understand the repository and trace one workflow

- Inspect `package.json`, the lockfile if present, Angular and TypeScript
  configuration, and the relevant routes, components, templates, services,
  and tests. Identify the Angular version and conventions already in use.
- If I specify a workflow, stay within that scope. Otherwise, choose one
  representative workflow and explain why it is a useful starting point.
- Trace it from user input or file selection through validation, processing,
  state updates, and rendering. Point to the files and symbols involved.
- If the original Python/Tkinter implementation is available, compare the
  same workflow. Identify which behavior was preserved, which differences
  you can confirm, and what you cannot verify. If the Python source is not
  available, say so and do not claim parity.
- Look for callbacks or components that mix responsibilities such as UI
  updates, validation, parsing, calculations, file access, and API calls.
  For each finding, explain what is hard to test or change today. Do not
  treat file length alone as a problem.

### 2. Propose clear boundaries

Use the following rules to decide what stays and what moves:

| Destination | What it should own |
| --- | --- |
| Feature page component | Screen-level coordination, connections between child components and services, and UI state owned by that screen. |
| Child component | A coherent piece of UI and its local interactions. Give it typed inputs for data and configuration, and typed outputs for meaningful user actions. |
| Angular service | A focused capability such as API access, I/O, or workflow logic that needs injected dependencies or genuinely shared state. State who owns any state and how long it should live; do not make feature state global by default. |
| Plain TypeScript function | Deterministic parsing, validation, transformation, or calculation that can be tested without Angular and does not need injected dependencies. |
| Existing Python code | Calculations or processing that still belong to Python. If Angular needs to call them, identify the existing interface or propose an explicit one. Do not silently duplicate, replace, or port algorithms. |

Design for reuse without forcing it:

- Identify UI that is already duplicated or has a concrete second consumer
  in this repository. Name the consumers and show which inputs and outputs
  would let them use the same component.
- A child component can be worth extracting even with one consumer if it
  has a clear responsibility and makes the feature easier to understand or
  test. Keep it feature-local until there is a reason to share it.
- Reusable presentation components should not know about page-specific
  routes, API calls, or the feature's workflow state. For example, a plot
  component can receive series and axis labels and emit a selection without
  knowing how the data was loaded or calculated.
- Do not replace a large component with a catch-all service. Avoid generic
  base classes, app-wide state, and configurable components with many
  flags unless the code shows a concrete need.
- Organize files by feature and follow the repository's existing conventions.
  Do not introduce a new library or migrate Angular APIs as part of this
  refactor unless I approve it separately.

### 3. Present the plan and stop

Return:

1. **Current flow:** Show the workflow and its main dependencies, using file
   paths and symbol names.
2. **Findings:** List up to five concrete issues in priority order. Distinguish
   confirmed issues from suspected ones.
3. **Proposed flow:** Show what stays in place and what moves. For each
   proposed component, service, or function, explain its responsibility,
   dependencies, and proposed interface. For reusable components, name
   current or likely consumers and distinguish between the two.
4. **Recommended first change:** Pick one small refactor that can be reviewed
   independently. List the files it would touch, the behavior it must
   preserve, the main regression risk, and the checks you would run.
5. **Parity gaps:** List confirmed Python-versus-Angular behavior differences
   separately. Do not fix them as part of a structural refactor without
   approval.

Stop here and wait for me to approve a specific change.

## Phase 2 — Implement only the approved change

- Keep the diff focused. Preserve unrelated local changes and avoid unrelated
  formatting, renames, dependency upgrades, and cleanup.
- Preserve the current UI, routes, data contracts, accepted file formats, and
  observable behavior unless the approved scope says otherwise. For workflows
  that produce numerical results, use representative fixtures and compare
  outputs against an established baseline. Do not invent tolerances or claim
  Python parity without checking it.
- When moving logic without adequate tests, capture the existing behavior
  before moving it where practical. Cover the normal path and relevant
  edge cases, such as malformed input, empty results, or failed requests.
- Run the relevant checks using the repository's existing scripts. Report
  the exact commands and what passed, failed, or could not be run. Do not
  claim verification you did not perform.
- Summarize the files changed, the new responsibility boundaries, any
  intentional behavior changes, and remaining risks. Stop before starting
  another refactor.