# Development roadmap and review gates

**Current stop · [P5B review](PHASE_5B.md).** The user explicitly authorized P5B and its minimal WebSocket dependencies. Earlier human visual acceptance is pending. Wait for separate P5C approval. The approved phase order and exit criteria below are unchanged. Obtain approval for consequential installs, provisioning and publishing. Each phase includes UI, accessibility, errors, security, migrations, tests and documentation.

## Traceability

Each functional requirement has exactly one primary exit gate. Later regression and integration work are cumulative. F28 is a decision gate, not a promise of file storage. N15 applies to every implementation gate; other targets below identify first or especially important checks.

| Gate | Primary functional IDs | Dependencies | Focus quality IDs |
| --- | --- | --- | --- |
| P0 | — | Empty workspace inspection | Planning and traceability only |
| P1 | F24, F25 | Approved P0 | N06, N07, N15 |
| P2 | F01, F02 | P1 | N02, N12 |
| P3 | F03, F04, F05 | P2 | N01, N12 |
| P4 | F06, F23 | P3 | N01, N09, N12 |
| P5 | F07, F08, F09, F13, F14, F26 | P4 | N01, N03, N04, N05, N08, N13 |
| P6 | F10, F11, F12 | P5 | N02, N04, N10, N11 |
| P7 | F15, F16 | P5, P6 | N01, N04, N12 |
| P8 | F17, F18, F21, F22 | P3, P7 | N01, N09, N12 |
| P9 | F19, F20, F27 | P4, P7, P8 | N06, N07, N09 |
| P10 | F28 | P1–P9 | N01–N16 |

## Phase work and evidence

### P0 · architecture and product baseline

- **Deliver:** 17 Markdown files, nine Mermaid diagrams, technology review, scope boundaries, acceptance targets and handoff. No runtime work.
- **Exit:** inspect inventory, links, coverage, cross-document contracts and open risks. User reviews before implementation.
- **Concept and risk:** distinguish design reasoning from proof. Avoid prematurely treating a documented integration or free-tier assumption as validated.

### P1 · foundation and original interface

- **Deliver:** after approval, establish isolated project tooling, strict ESM workspace boundaries, compatible web/API builds, minimal health check, CI check definitions and a design-system slice. Build landing, responsive navigation, theme, status examples and representative editor and board **layout states** with synthetic data. Do not imply working sync.
- **Exit:** reproducible clean build, Nest injection smoke check, type boundaries and keyboard navigation in both themes. Capture narrow and desktop layouts, focus, error, empty and long-content cases.
- **Tests:** unit and component harness, Playwright smoke and accessibility checks; verify actual engine, peer, OS and browser compatibility. Record commands only once they exist.
- **Learn / risk:** ESM, dependency graphs, tokens and semantic layout. Mitigate framework version drift and generic dashboard styling with lockfile evidence and early UI critique.

### P2 · identity and account safety

- **Deliver:** isolated PostgreSQL schema and migrations, registration, login, logout, sessions, profile, password change, account settings, CSRF and rate controls. Provide device settings; actual saved-copy management arrives in P6.
- **Exit:** a synthetic account can return, update its profile, change credentials and revoke another session. No leaked secret, reusable old session or unsafe cross-origin command.
- **Tests:** fresh and upgrade migrations, real database uniqueness, authentication negative cases, cookie and expiry checks, keyboard form and error paths.
- **Learn / risk:** password cost, session fixation, validation and privilege separation. Bound hashing concurrency; verify runtime and migration credentials are distinct.

### P3 · multi-tenant access

- **Deliver:** workspace picker and dashboard, create/switch/rename, ownership transfer, workspace archive/reopen, invitations, members, reusable action policy, audit writer and role-aware UI.
- **Exit:** two independent workspaces pass all currently applicable matrix cells; one winner on invite races, exactly one active owner after transfer, no stale administrator escalation.
- **Tests:** policy table, scoped joins, direct-ID attacks, concurrent redemption, grant revision and owner invariants, synthetic multi-account browser paths.
- **Learn / risk:** transactional authorization and multi-tenancy. Do not mistake frontend capabilities or a cached role for permission.

### P4 · document organization and lifecycle

- **Deliver:** folder tree, breadcrumbs, shared list, metadata creation and moves, server-seeded empty generation, Trash, recovery and scoped activity events. Introduce the lifecycle fence before accepting editor writes.
- **Exit:** navigate and reorganize a nested tree; recover an archived document through a new generation without losing its seeded state or reviving stale access.
- **Tests:** cycle/depth races, cross-workspace parents, revision conflicts, archive exclusions, recovery and metadata latency. Retest with populated documents in P5–P7.
- **Learn / risk:** recursive SQL, compound constraints and optimistic concurrency. Avoid a temporary REST body-save path that would later compete with sync.

### P5 · online collaboration and durable acceptance

- **Checkpoints:** P5A builds the rich-text editor, local-only CRDT replica, undo, schema, lifecycle, security and temporary status. P5B establishes secure WebSocket collaboration and server-side admission. P5C establishes durable update persistence, receipts, acknowledgements, catch-up and recovery. P5D adds presence and integrated security, performance and acceptance. Each checkpoint requires explicit approval before the next. The full P5 exit criteria below remain mandatory.
- **Deliver:** first prove two-tab Tiptap/Yjs compatibility, local undo and caret awareness. Then implement authorized binary sessions, isolated validation, append/receipt transactions, room rebuild, checkpointing, catch-up, presence and truthful status UI. Online-only mode must warn when unsaved; offline persistence follows in P6.
- **Exit:** two authenticated users see converged rich text, a viewer cannot inject changes, an invalid update cannot poison a room, and restart after a lost ack returns one committed effect. Demonstrate out-of-order dependency handling and bounded memory before expanding scope.
- **Tests:** [fault and performance protocol](TESTING_STRATEGY.md), including 100 seeds, 1,000 duplicate deliveries, concurrent revoke, malformed input, committed-tail compaction, presence expiry, slow peers and paint budgets.
- **Learn / risk:** CRDT convergence versus durable delivery, backpressure and authorization races. Reject the provider design if unresolved updates can disappear or metadata can bypass policy.

### P6 · offline continuity

- **Deliver:** opt-in offline copies, versioned shell, transactional IndexedDB journal, outbox replay, multi-tab invalidation, reconnect backoff, device cleanup and explicit local/server status.
- **Exit:** a writer edits, closes and reopens offline while another writes online; reconnect converges. Expired login locks work; grant loss prevents upload. Quota failure never reports a local save.
- **Tests:** offline cold navigation with a cached shell, tab crashes, duplicate senders, logout, switched identity, schema change, storage refusal, long gaps, archive races and N10–N11 trials.
- **Learn / risk:** local transaction boundaries, browser lifetime and causal replay. Make cache limits and unavoidable offline revocation delay visible.

### P7 · history and safe restoration

- **Deliver:** labeled immutable versions, previews, manual and automatic checkpoints, comparison, manager confirmation, displaced-state preservation and separate draft recovery after generation changes.
- **Exit:** a stale preview cannot overwrite later work. A successful restore has a preserved prior version and new generation, including after request retry and process restart.
- **Tests:** race both commit orders, restore while one editor is offline, replay old IDs, recover populated Trash, verify content, anchors and checkpoint retention.
- **Learn / risk:** snapshot lineage, compare-and-swap and irreversible user intent. Never inject an old snapshot into a live merge stream.

### P8 · discussion, discovery and accountability

- **Deliver:** anchored threads, mentions, inbox and read state, scoped full-text projection, workspace search, member activity and management audit views.
- **Exit:** mentions create one notification per eligible recipient, deleted anchors remain understandable, search catches up after a restart, restricted history and snippets never leak.
- **Tests:** duplicate POST, detached or old-generation anchors, withdrawn access, projection races, search workload, audit completeness and accessible panel navigation.
- **Learn / risk:** idempotent side effects, eventual consistency and data minimization. Invalidate projections on lifecycle changes and always scope the final read.

### P9 · planning boards and portable output

- **Deliver:** Kanban boards, lanes, assigned cards, due dates, revisioned moves by drag, menu and keyboard; authorized Markdown and plain-text export of a committed head.
- **Exit:** stale moves cannot silently overwrite order; non-drag paths achieve the same outcome. Export preserves supported text and describes unsupported formatting and pending changes.
- **Tests:** parallel moves, removed assignees, focus after reorder, narrow layouts, Unicode, escaping, dangerous links, export denial and reference latency.
- **Learn / risk:** ordered relational state versus collaborative text. Start with transactional positions; do not apply a text CRDT to every conflict.

### P10 · release rehearsal and conditional enhancements

- **Deliver:** cumulative regression and accessibility review, security and performance evidence, migration rollback and backup drill, resource limits, reproducible synthetic demonstration and zero-cost hosting assessment. Evaluate F28 independently. No deployment or publication without approval.
- **Exit:** all core flows demonstrated, N01–N16 assessed against recorded conditions, unresolved exceptions visible. F28 either meets all [security conditions](SECURITY.md) with approval or is explicitly deferred and absent. If hosting fails its constraints, demonstrate locally and identify unmet hosted targets.
- **Tests:** full cross-browser matrix, load and fault trials, quota and cold-start behavior, isolated restore, secret scan, permission review, smoke and rollback rehearsal. Record actual results separately from targets.
- **Learn / risk:** operational readiness, capacity planning and cost control. A successful synthetic demo is not commercial readiness.

## Review checklist at each exit

Update [progress](PROGRESS.md), [handoff](HANDOFF.md) and any changed [decisions](DECISIONS.md). Include requirement IDs, observable evidence, exact checks, skipped work and reasons, remaining risks, scope changes and recovery strategy. Keep earlier tests. No phase may convert a conditional enhancement into a dependency of core collaboration without revisiting feasibility.
