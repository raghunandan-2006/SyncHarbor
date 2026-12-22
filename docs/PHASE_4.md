# Phase 4 · document organization, hierarchy and recovery

**Checkpoint:** 22 December 2026. Phase 4 (F06 and F23) was explicitly authorized against SyncHarbor main at `94296b0847cdedf6034fbf264362e0e62339265f`. The initial worktree was clean and the local origin/main tracking ref and live `git ls-remote origin refs/heads/main` matched the baseline on 21 December and again on resumption. The only inspected Compose project was SyncHarbor. On resumption the Docker engine was offline. It was started and only the existing SyncHarbor test database container was restarted on its assigned loopback port 55474. The development container remained stopped. No commits, staging, pushes, external provisioning or publishing. Actual additional expenditure ₹0.

**Gate:** Phase 4 implementation and cumulative automated local verification passed. The Phase 4 review gate remains open for human visual acceptance, screen-reader review and hosted CI verification. No persistent schema deployment was performed. Phase 5 requires explicit independent authorization.

## Resumption inventory

| Status at resumption | Scope |
| --- | --- |
| Implemented | The resource and lifecycle API, three models and migration, workspace fence, generation seed, role-aware document workspace, tree and Trash, eight new integration cases, one additional distinct browser scenario, screenshot gallery and design/learning updates. |
| Partially verified | Prior successful integration and Chromium records, the interrupted full browser run, enhanced execution-plan harness and draft Phase 4 report. |
| Pending | Final reproducible build and regression runs, expanded keyboard/folder lifecycle evidence and plan analysis, secret and dependency checks, completion report and gate status. Persistent schema deployment is excluded by the resumed request. Human visual and screen-reader review and hosted CI are still outstanding. |

## Acceptance and scope

| Requirement | Implemented outcome | Evidence |
| --- | --- | --- |
| F06 · persistent document/folder organization | Root and nested creation, stable UUID routes, renaming, moves, breadcrumb navigation, accessible disclosures and metadata lists | Local automated pass. PostgreSQL tests cover stable IDs, folder/document moves, depth eight, self/descendant/cross-workspace rejection, invalid destinations and reciprocal moves. All three browser engines exercise nested navigation and stable routes. |
| F23 · reversible archive and recovery | Archived documents are absent from normal navigation and direct retrieval. Trash and confirmed recovery preserve the UUID and advance the generation from the frozen empty logical baseline. | Local automated pass. PostgreSQL tests check exclusion, archive/recover revisions, original-parent fallback, immutable generation history and atomic rollback. All three browser engines verify Trash and recovery. Populated content recovery will be reverified when collaborative content exists. |
| Approved folder removal rule | Empty folders can be archived and recovered. A folder containing any child, including a separately archived child, is refused. | Integration coverage verifies empty-folder restore, nonempty rejection, independently archived children and conflicting create/move races. |
| N01 · tenant safety | Shared live policy, scoped ID lookups, composite parent foreign keys and serialized lifecycle changes | Real PostgreSQL role, direct-ID, active/archived and revoked-grant exercises. |
| N09 · metadata performance | Bounded full collection snapshots, name and parent indexes, constant number of collection queries | Local 100-folder/1,000-document samples below. |
| N12 · security events | Actor, workspace, target type encoded in event kind, resource ID, timestamp and request ID in one atomic business transaction | Event tests, injected event failure and insert-only role checks. |
| N06/N07/N15 · quality | Existing tokens, native controls, dialogs, keyboard disclosure, responsive layouts, cumulative test harness | Final browser, accessibility and build evidence below. Human accessibility and hosted checks remain pending. |

The approved design restricts core recovery to reversible archival and explicitly permits removing only empty folders. The requested descendant cascade is resolved by that rule. Archived children remain individually recoverable, and are never implicitly restored. Permanent deletion is outside P4. Rich-text editing, collaborative state, offline copies, actual Kanban, content history and public sharing are future slices.

## Database and lifecycle architecture

The fourth migration [202612210004_documents](../apps/api/prisma/migrations/202612210004_documents/migration.sql) extends nine models to twelve with Folder, Document and DocumentGeneration. Parent links are nullable for root and constrained by composite workspace/parent foreign keys. Folder adjacency lists permit a single-edge move and inexpensive inserts. Bounded recursive CTEs walk ancestors and subtree heights under the shared workspace fence, including archived folder descendants. Depth 8 is permitted, and 9 rejected. A simple self-reference check also runs in PostgreSQL.

Materialized paths accelerate ancestor reads but change every descendant path on a move. Closure tables materialize ancestor pairs with additional insert/update maintenance. Nested sets support range-based traversal at the expense of interval maintenance. Adjacency lists suit the bounded depth and collection workload.

Both resources use immutable UUIDs, workspace and original creator associations, modifier and archive-actor associations, positive revisions, timestamps, label, parent and archive flag. Name and title validation follows the existing trimmed NFC 1–64 code point policy. Duplicate names are allowed, with identity and changes keyed by UUID. Indexes cover workspace, parent, archive state, name/title and ID. Original parent references stay intact at archive. Physical deletion is denied by runtime privileges and restrictive foreign keys.

Document creation seeds a DocumentGeneration with number 1, schema version 1, head sequence 0 and an explicit empty logical baseline. A deferred composite current-generation FK references the document's own generation, allowing atomic creation and recovery. Recovering a document seeds the next generation while preserving prior immutable rows. Folder recovery keeps its identity and revision lineage. A parent missing through normal operation is prevented by referential integrity. A legacy archived parent triggers root fallback. A fixture tests this fallback through the migration role.

There is no temporary REST content write path. Phase 5 must migrate the logical empty marker into an actual validated Yjs checkpoint representation and extend the generation fence before permitting content writes. Populated document recovery needs renewed evidence.

## Authorization and invariants

| Action in active workspace | Owner | Administrator | Editor | Viewer |
| --- | --- | --- | --- | --- |
| Read tree, folders, documents and active metadata | Yes | Yes | Yes | Yes |
| Create / rename / move folders or documents | Yes | Yes | Yes | Denied |
| Archive document or empty folder | Yes | Yes | Yes | Denied |
| List Trash / recover archived resources | Yes | Yes | Yes | Denied |
| Permanent deletion | Unavailable | Unavailable | Unavailable | Unavailable |

| Enforcement | Invariant |
| --- | --- |
| PostgreSQL | Resource ID uniqueness, existence of account/workspace/parent, same-workspace parent, immediate self-parent denial, paired archive metadata, stable generation FK, immutable historical seed by role privileges |
| Application under workspace fence | Live membership and role, active workspace/resource, ancestor existence and activity, longer cycles, eight-level depth including moved subtree, empty-folder archive, original-parent recovery, caps and optimistic revision checks |
| Both | Workspace-scoped resource location, actor attribution and transactional metadata/event consistency |

Owner, Administrator, Editor and Viewer grants are evaluated by the same Phase 3 action policy. All resource commands and reads use the same session/account then workspace lock order before loading the current grant. Removed members and foreign workspace identifiers cannot retrieve a resource, including from an existing session. Archived workspaces deny ordinary operations even to their owner. Authoritative database state governs every route. All unsafe requests retain Origin, CSRF and exact body validation. Creation uses the existing per-account resource creation rate budget. Metadata and security events use parameterized queries and request IDs. There are no new private event-read endpoints.

## Concurrency and transaction evidence

The account/session lock precedes the workspace row lock. Every hierarchy change, membership removal and workspace archive uses this fence. The recursive validation and subsequent write occur in a single transaction. Different accounts still serialize on the same workspace, so reciprocal moves cannot both pass their ancestor checks. The lock granularity can queue ordinary requests under contention, and queries have existing timeouts. A timeout or conflict must be reconciled with a fresh read before retrying. The UI sends no automatic mutation retries.

Executed PostgreSQL tests race reciprocal folder moves, document movement and creation against folder archive, recovery against child creation, two competing renames, repeated restore, concurrent archive/recover, revocation against document creation, and workspace archive against document creation. A held workspace row creates a revocation contention window and is released in the test's finally block. Tests verify outcomes and committed state including absence of active children under archived parents. An injected event failure rolls back document and generation creation.

The migration retains separate runtime and migration credentials. Runtime has SELECT and INSERT on metadata and generation tables, restricted UPDATE columns on metadata and insert-only event fields. Real runtime queries exercise permitted actions and receive PostgreSQL denial for DELETE on Folder/Document, UPDATE of workspace identity or historical generation, and ALTER TABLE. Composite parent violations and self-parenting return constraint errors. Earlier Phase 3 privilege and ownership tests also run.

## API and frontend

The complete [endpoint inventory](API_DESIGN.md) covers 16 method/resource combinations. The resource contract uses explicit permitted fields and decimal revision strings, consistent with existing workspace operations. A document/folder archive is a 201 POST or 200 DELETE returning the archived metadata. GET archived resources is unavailable. The API supports 500 folders and 2,000 documents per workspace including Trash. Lists are bounded by those caps and deterministic label/ID ordering. Capacity is not reclaimed by archival.

The real workspace selector opens a document workspace with a semantic navigation disclosure tree, shared documents, breadcrumbs, resource lists, modal creation/rename/move forms, explicit archive/recover confirmations and metadata detail routes. Query keys include account, session, workspace, grant revision and resource ID for direct details. The tree supplies authorized navigation, breadcrumbs, and scoped shared filtering. Direct detail fetches are reconciled with the authorized tree snapshot by resource revision. Confirmed mutations invalidate scoped data and notify other tabs. Requests from a switched workspace are cancelled and discarded. Focus returns to the opening action control where it is still present, and failure states hide unverified detail. Both themes and narrow layouts reuse the Phase 1 tokens. Task/board previews remain labeled synthetic.

## Verification

Environment is Windows x64 build 26300 on an AMD Ryzen 5 5500U with 12 logical CPUs and approximately 7 GiB of OS-visible memory. The project-local runtime is Node 24.24.0, npm 11.21.3, PostgreSQL 17 test cluster, Prisma 7.10.1 and existing Chromium 161.0.8219.4, Firefox 162.0.1 and WebKit 27.2 browser binaries. The root README documents the exact PowerShell environment. All database tests use the npm wrappers and disposable test databases. Synthetic accounts and metadata were used.

| Command | Result |
| --- | --- |
| npm run build:api | Pass |
| npm run build | Pass |
| npm run typecheck | Pass |
| npm run lint | Pass |
| npm run db:verify | Pass, seeded P3 workspace/Owner upgrade and fresh deployment, each repeated, four migrations |
| npm run test:integration | Pass, 45 distinct tests across three files, including 36 prior and 9 new |
| npm run test:browser -- --project=chromium --grep "persistent document workspace" | Pass, intermediate Phase 4 focused scenario |
| npm run test:browser -- --project=chromium tests/browser/workspaces.spec.ts | Pass, all 3 affected workspace scenarios on final patched graph |
| npm run test:browser | Pass on final patched graph, 18 scenarios each in Chromium (2.0 min), Firefox (2.4 min) and WebKit (2.3 min). 54 successful executions. |
| npm test | Pass, 6 distinct unit cases on the patched dependency graph |
| npm run db:setup | Excluded by resumed request, which disallows persistent deployment. The previous automatic approval review also rejected modification of the persistent databases before separate approval. Disposable deployments passed. |
| npm run format:check, npm run secrets, git diff --check | Pass on the final build |
| npm audit --audit-level=high and npm audit --omit=dev --audit-level=high | Pass, 0 vulnerabilities after approved override |
| npm ls mysql2 prisma | Pass, Prisma 7.10.1 and mysql2 3.25.0 |
| npm ci --dry-run --ignore-scripts --strict-peer-deps --fund=false | Pass, lockfile and strict-peer install plan. Existing local dependencies were updated through the targeted install, and this was a dry run of clean installation. |

The first integration attempt placed the added cases before the Phase 3 clean-list assertion, so that assertion failed against additional synthetic fixtures. Moving the new cases after the earlier suite preserved its original assertion. A subsequent benchmark seed exposed an ambiguous SQL alias, which was qualified and rerun successfully. Chromium first found an incorrect test locator for the theme select, corrected to the existing combobox locator. During the intermediate full browser run the updated focus test ran against the prior WebKit build and exposed the missing focus restoration. The current implementation includes explicit restoration and direct resource-scoped queries. The final workspace rerun and cumulative browser run passed.

On resumption, the comprehensive 18-scenario run passed across all three engines (54 executions). Subsequent final review added the collection-capacity boundary, direct member attribution, recovery destination previews and Unicode-length form validation. On the final patched graph the 3-scenario Chromium focused rerun and full 54-execution cumulative run passed. Those executions are separate from the 69 distinct cases (6 unit, 45 integration, 18 browser). All original 59 distinct cases are retained, with 9 additional integration cases and one additional browser scenario. Intermediate reruns and benchmark observations do not increase the distinct count.

### Browser and accessibility results

| Engine | Distinct browser scenarios | Passed final executions | Automated accessibility |
| --- | ---: | ---: | --- |
| Chromium 161.0.8219.4 | 18 | 18 | Zero axe violations in scanned states |
| Firefox 162.0.1 | 18 | 18 | Zero axe violations in scanned states |
| WebKit 27.2 | 18 | 18 | Zero axe violations in scanned states |

The Phase 4 scenarios exercised real folder creation, rename, move, empty-folder archive and recovery, expansion and collapse via keyboard, document creation and stable route, keyboard context disclosure with visible outline, Escape and return focus, invalid name feedback, destination disabling and restoration confirmation, Trash, Viewer and Editor controls, shared attribution and membership revocation while a document is open. The browser tests also checked cross-tab rename invalidation, a delayed obsolete resource response, initial loading, server error and Retry. Layout checks ran at 320, 768, 1440 and 1920 CSS px in light and dark themes. At 320 and 768 px the tests increased root font size to 200% and verified zero page-wide overflow and no controls outside viewport bounds. Reduced-motion emulation verified the zero-duration transition token. Earlier shell scenarios retain additional reflow and effective zoom coverage. The automated checks do not include human screen-reader use or manual browser zoom acceptance.

### Isolation at exit

The read-only test-container inspection after all runners exited reported PostgreSQL 17.12, three migrations in the existing persistent test database and zero databases matching the disposable check naming convention. The web and API review ports were free. Only the existing SyncHarbor test service had been started on resumption. It was stopped cleanly after verification, and the development container remained stopped. Both original volumes and all three credential files were preserved.

Both npm audits initially flagged the updated [mysql2 SQL injection advisory](https://github.com/advisories/GHSA-f763-mv98-7rv9). SyncHarbor uses PostgreSQL and the pg adapter, so the vulnerable MySQL query path is absent. The strict npm audit gate nevertheless failed. The user authorized a targeted override to mysql2 3.25.0 under Prisma 7.10.1. The initial install retained 3.24.4, and `npm ls` exposed the invalid resolution. The targeted update changed only mysql2 and removed named-placeholders, which the new driver no longer requires. Both full and production-graph audits now report zero vulnerabilities. Prisma remains at 7.10.1, with the original PostgreSQL driver. See [decisions](DECISIONS.md).

## Performance and query analysis

The 22 December final integration run on the patched graph created a disposable synthetic workspace with 100 folders (nested beneath roots) and 1,000 documents, then a small number of additional test resources. A separate capacity case verified 500 folders and 2,000 documents, archived two items, confirmed complete active and Trash listing, and rejected additional creation. Samples are warm end-to-end loopback HTTP operations, including authorization and database commits. Ten observations each, median of middle values and nearest-rank p95 (maximum for ten). PostgreSQL calls include transaction and authorization statements. The independent Chromium test ran concurrently and may have influenced timings. No query parameters, credentials or content were captured.

| Operation | Samples | Median ms | p95 ms | Total PostgreSQL calls |
| --- | ---: | ---: | ---: | ---: |
| Document listing | 10 | 52.6 | 77.3 | 90 |
| Folder listing | 10 | 29.8 | 41.0 | 90 |
| Hierarchy retrieval | 10 | 65.2 | 95.7 | 100 |
| Breadcrumb retrieval and traversal | 10 | 63.9 | 89.5 | 100 |
| Document creation | 10 | 39.7 | 56.6 | 120 |
| Folder movement | 10 | 43.2 | 86.9 | 125 |
| Soft deletion | 10 | 37.5 | 65.5 | 110 |
| Restoration | 10 | 38.4 | 56.1 | 120 |

After ANALYZE, the test ran EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) for five representative predicates. The plan summary excludes parameter values.

| Query | Plan and rows returned | Execution ms | Shared hits / reads |
| --- | --- | ---: | ---: |
| Root folders | Sort over sequential scan, 12 rows | 0.091 | 4 / 0 |
| Document siblings | Sort over bitmap heap and index scan using Document_workspaceId_parentId_archivedAt_title_id_idx, 10 rows | 0.067 | 12 / 0 |
| All active documents | Limit and sort over sequential scan, 1,011 rows | 5.537 | 22 / 0 |
| Ancestor CTE | Recursive union, hash join and worktable scan, 2 rows | 0.087 | 8 / 0 |
| Subtree CTE | Recursive union and hash join, 11 nodes aggregated to one height | 0.131 | 12 / 0 |

A bounded folder snapshot and document snapshot require one collection query each. Listing and breadcrumb derivation have counts independent of individual resource count, and member display names reuse the scoped workspace member-list API. Moves use bounded CTE ancestry and subtree validation. Root moves skip the ancestor query. PostgreSQL selected sequential scans for small tables and broad-list filters and used the sibling index for a selective document parent. No speculative index or cache cluster was added. All 80 measured operations succeeded, with the largest p95 at 95.7 ms, within N09's 300 ms reference metadata budget. Reference-load and production capacity remain to be measured. No synthetic benchmark modifies persistent demonstration data.

## Review artifacts, changed files and continuity

The screenshot gallery is local at `.review/phase-4/index.html`. All 12 image references resolve. The browser workflow captures empty space, nested document details, move and folder-recovery dialogs, Trash, four widths/themes, Viewer metadata, shared-document attribution and service error. The gallery and screenshot captures remain ignored from Git. The development review inspected the desktop, narrow dark layout, shared list and recovery confirmation captures. Human visual acceptance and screen-reader testing require separate review.

| Area | Files |
| --- | --- |
| Schema and SQL | apps/api/prisma/schema.prisma; apps/api/prisma/migrations/202612210004_documents/migration.sql |
| Backend | apps/api/src/resources.ts; apps/api/src/workspaces.ts |
| Shared contracts | packages/contracts/index.ts |
| Approved dependency patch | package.json, package-lock.json |
| Frontend | apps/web/src/DocumentsWorkspace.tsx; apps/web/src/workspace-data.tsx; apps/web/src/Workspaces.tsx; apps/web/src/main.tsx; apps/web/src/workspaces.css |
| Tests and wrapper | tests/integration/workspaces.test.ts; tests/browser/workspaces.spec.ts; scripts/database.mjs |
| Project guidance | AGENTS.md; README.md |
| Design and learning | docs/API_DESIGN.md; docs/ARCHITECTURE.md; docs/AUTHORIZATION.md; docs/DATABASE_DESIGN.md; docs/DECISIONS.md; docs/DEVELOPMENT_ROADMAP.md; docs/FRONTEND_DESIGN.md; docs/REQUIREMENTS.md; docs/SECURITY.md; docs/SYNCHRONIZATION.md; docs/TECHNICAL_LEARNING.md; docs/TESTING_STRATEGY.md |
| Evidence and continuity | docs/PHASE_4.md; docs/HANDOFF.md; docs/PROGRESS.md |

The [learning guide](TECHNICAL_LEARNING.md) adds adjacency lists, recursive CTEs, bounded traversal, cycle prevention, composite keys, referential integrity, archive/recovery, stable IDs, generations, isolation and deadlocks, index and plan analysis, N+1 prevention, resource authorization, accessible navigation and cache invalidation exercises.

## Remaining review conditions

- F06 and F23 implement the approved organization and reversible metadata lifecycle, including the explicit empty-folder rule. Phase 5 must prove the same restoration invariant when documents contain validated collaborative checkpoints.
- The local collection caps deliberately include archived resources. Full authorized snapshots make navigation reads bounded, and server authorization takes the same workspace lock as mutations. Larger workspaces, contention and reference-load capacity require additional evidence.
- A disconnected browser can only learn about revocation after reconnecting. Online queries refresh periodically and on focus, and local same-origin tabs receive invalidation hints. Every API access rechecks current grants.
- The existing persistent database volumes and credential files were preserved. The fourth migration was verified on disposable fresh and seeded-upgrade databases. The persistent development/demo deployment was excluded from this resumed request.
- Human visual acceptance, screen-reader testing and hosted CI verification remain outstanding. The gate stays open, and Phase 5 needs explicit approval.

## Demonstration and Git review

For review use the screenshot gallery or the README's local checks. The development browser demonstration requires authorization to apply the additive migration to the persistent development and test databases. Once authorized, follow the documented start and setup commands, then open `http://127.0.0.1:4317/#/workspaces` and select Documents inside an active workspace.

Hosted GitHub Actions could not be verified. The read-only live ref check matched the approved baseline, the web Actions page was inaccessible, and unauthenticated GitHub API checks on both dates returned HTTP 404. The existing verification workflow runs the dependency audit before its build and test gates. No authenticated Actions tool is available.

Git remains at `94296b0847cdedf6034fbf264362e0e62339265f` on main, matching origin/main at the final read-only check. The worktree has 27 modified tracked files and five new untracked files, enumerated above. The index is clean. The 12 screenshots and HTML gallery are ignored review artifacts. No staging, commit or push occurred. Recommended commit message after human review and separate authorization is `feat: add persistent document hierarchy and reversible recovery`.

Phase 5 prerequisites include explicit approval, review of all outstanding gates, validated Tiptap/Yjs compatibility, conversion of the empty logical generation into the server-owned checkpoint representation, binary validation, live session/grant/generation fencing and durable commit/ack evidence. Retest Trash recovery with populated content. Keep zero additional expenditure and SyncHarbor isolation.
