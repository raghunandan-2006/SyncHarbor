# Phase 5A · rich-text editor and CRDT foundations

**Review gate · 22 December 2026.** The user explicitly authorized this checkpoint and the required editor dependencies. Baseline `84abab46625a124c74f3c209453518b2602f5ab2` on `main`; the clean worktree, local origin/main and live authenticated remote ref matched before implementation. Scope is exclusively SyncHarbor. Phase 5B requires separate explicit approval.

## Requirements and trust boundaries

| Requirement | Phase 5A scope | Remaining Phase 5 acceptance |
| --- | --- | --- |
| F07 | Real document-route rich text, keyboard and toolbar, collaboration-aware local history | Integrated local undo during authenticated network collaboration |
| F08 | Foundation only | Two signed-in editors see each other's edits in real time |
| F09 | Pending | Named carets, selections, presence and expiry |
| F13 | Yjs model, schema round trip, independent-replica convergence and differential repair | Validation and convergence of accepted network operations, restart and recovery |
| F14 | In-memory duplicate application and delayed predecessor experiments | Durable receipt per stable ID, dependency repair, exact-byte binding and restart |
| F26 | Explicit in-memory temporary and unsaved body states | Connecting, reconnecting, syncing, confirmed, failed and blocked protocol states; P6 local durability |

N01, N03, N04, N05, N08, N13 and N15 retain the original [quality targets](REQUIREMENTS.md). Local tests cover the applicable portions of N01, N03, N06, N07, N08 and N15. Full socket authorization, restart durability, durable replay, remote paint, room memory and presence are future P5 evidence. Earlier human visual acceptance and populated recovery remain outstanding.

## Editor design

[Schema version 1](../packages/editor/index.ts) binds a named `body` Y.XmlFragment to Tiptap's collaboration extension. Allowed nodes are doc, paragraph, text, heading (2–4), hardBreak, bulletList, orderedList, listItem, taskList, taskItem, blockquote and codeBlock. Allowed marks are bold, italic, underline, strike and link. Headings and lists have bounded attributes. Code blocks accept plain code text. No images, files, arbitrary embeds or custom HTML nodes are available. The shared package can be used by the later server-side validator without React.

The [editor route](../apps/web/src/DocumentsWorkspace.tsx) combines verified active workspace, tree and direct document reads. The React key binds the account, session, workspace, grant revision, document and generation. The [editor component](../apps/web/src/DocumentEditor.tsx) creates one Y.Doc and one Tiptap editor per mount. The editor view reconciles ProseMirror transactions into the Yjs tree. Cleanup destroys the editor and its plugin views, releases subscriptions and warnings, then destroys Y.Doc. Switching workspace, document, account, grant or generation and access failure release the old body. A title rename or move uses the existing metadata identity and preserves the live editor. Viewers receive a read-only text surface. Mutation and egress authorization for sockets are future work.

The Yjs origin tracked by y-tiptap is `ySyncPluginKey`; the collaboration extension alone owns history. Yjs's default 500 ms capture groups nearby typing. The formatting toolbar watches both editor transaction state and undo manager stack notifications, so redo availability updates after a local undo even when the ProseMirror transaction fires before the final stack update. Independent remote origins are excluded from captured history. A new editor starts with empty undo history.

### State and content handling

The temporary replica begins blank. It does not read or modify the persistent logical seed. The status changes from Temporary content to Unsaved · temporary content on an edit. Metadata feedback is explicitly separate. Body edits survive only while this authorized view lives. Native unload and voluntary link/workspace-navigation confirmations offer best-effort loss prevention. Browser history traversal and forced security transitions may discard edits. No localStorage, IndexedDB, shared content API, Yjs provider, stable operation queue or receipt is added at this checkpoint. Account theme storage remains the existing independent preference system.

[Clipboard sanitation](../apps/web/src/editor-paste.ts) uses an inert template, removes active elements and embedded media, and strips disallowed attributes. ProseMirror parses supported semantic HTML into typed content. The schema rejects unsafe links, unexpected list and heading attributes, invalid node shape, and documents exceeding 250,000 content units, 5,000 nodes or depth 16. Clipboard strings are capped at one million code units before parsing. The HTTP(S) URL allowlist rejects other schemes, credentials, whitespace/control characters and overly long links. File paste/drop is refused. The user can apply a link from the named dialog or Ctrl/Cmd+K. A rejected local edit keeps the existing document and shows a limit message. This protects normal browser editing, while P5B needs independent server validation of bounded binary frames and candidates.

## Dependency compatibility

| Package | Pinned or resolved version | License |
| --- | --- | --- |
| @tiptap/react, core, pm, starter-kit, extension-collaboration, extension-list | 3.35.3 | MIT |
| @tiptap/y-tiptap | 3.3.3 | MIT |
| yjs | 13.6.33 | MIT |
| y-protocols (peer) | 1.0.7 | MIT |
| React / React DOM | 19.3.1 | MIT |
| Prisma / mysql2 override | 7.10.1 / 3.25.0 | Existing approved graph |

Registry peer metadata was checked before the approved installation, with React 19, matching core/PM and Yjs ^13.6.13 supported. The strict npm install added 58 packages and retained the lockfile and mysql2 override. Comparing package-lock.json to the clean baseline confirmed zero changes to existing package versions. `npm ls` resolved a single Yjs copy and the intended Prisma/mysql2 versions. Full and production graph audits returned zero vulnerabilities after installation. [Decisions](DECISIONS.md) records compatibility sources and alternatives. The editor is lazy-loaded, with a Vite warning for its 534.30 kB minified (169.70 kB gzip) chunk. Measure startup and local paint again in integrated P5D.

## Verification ledger

The workstation is Windows x64 build 26300, AMD Ryzen 5 5500U, 12 logical processors and 7.3 GiB OS-visible physical memory, with project-local Node 24.24.0, npm 11.21.3, PostgreSQL 17 and the existing Playwright cache. All database execution uses the SyncHarbor npm wrappers with separate disposable databases on the test cluster. No persistent migration deployment is included.

| Command | Outcome |
| --- | --- |
| `npm install --strict-peer-deps --ignore-scripts --fund=false --audit=false` | Approved targeted graph installed, 58 new packages, zero existing package version changes |
| `npm install --package-lock-only --offline --strict-peer-deps --ignore-scripts --fund=false --audit=false` | Pass, declared browser Yjs dependency at the already resolved version |
| `npm run typecheck` | Pass |
| `npm run lint` | Pass |
| `npm test` | Pass, 13 distinct unit tests, including all six prior and seven new |
| `npm run build` | Pass, lazy editor chunk size warning |
| `npm run db:verify` | Pass, fresh and seeded upgrade with repeated deploy, four migrations |
| `npm run test:integration` | Pass, 46 distinct PostgreSQL-backed cases, including 45 prior and one new |
| `npm run secrets` | Pass, source and final browser build |
| `npm run test:browser -- --project=chromium --grep "temporary rich text"` | Focused pass before final expanded regression case |
| `npm run test:browser` | Resumed final cumulative run passed all 19 scenarios in each of three engines, 57 successful executions, exit code 0 |
| `npm audit --audit-level=high` and `npm audit --omit=dev --audit-level=high` | Repeated on resumption, both pass with zero vulnerabilities |
| `npm ls @tiptap/core @tiptap/pm @tiptap/react @tiptap/y-tiptap yjs prisma mysql2` | Repeated on resumption, matching Tiptap versions, one Yjs copy and mysql2 3.25.0 override |
| `npm run format:check`, `npm run lint`, `npm run secrets`, `git diff --check` | Passed after formatting the resumed browser fixture |
| `node node_modules/typescript/bin/tsc -p tsconfig.tests.json` | Passed on the resumed browser fixture |
| `git ls-remote origin refs/heads/main` | Live remote still matches `84abab46625a124c74f3c209453518b2602f5ab2` |

### Failures and corrections

- Seed 2 in the initial randomized test converged logically but had different Yjs deletion sets after delivering only original edits. Concurrent formatting integration can generate cleanup delete ranges. After adding bounded differential repair and stable independent test-client IDs, the 100 deterministic schedules passed in the final unit suite. Reproduce with `npm exec -- vitest run tests/unit/editor.test.ts -t "100 seeded"`; the LCG seeds are 1–100 and a failure names its seed.
- The task-list assertion initially counted Tiptap's visually hidden checkbox label. Targeting the actual task paragraph preserved the accessible checkbox. A later full-selection regression exposed that applying and then lifting a quote with an outer AllSelection failed. The formatting chain now normalizes whole-document selection endpoints into text positions for list and quote operations. The checkbox target-size axe finding prompted a minimum 24 CSS px input and 32 CSS px label.
- The undo manager can update its redo stack after ProseMirror emits a transaction. The toolbar now subscribes to Yjs stack changes. This fixed the reproduced disabled Redo control after undoing a deletion. The final focused editor flow also verifies the real editor and Y.Doc report destroyed and the undo manager no longer tracks its own origin after repeated route changes.

### CRDT evidence

The seven new [unit cases](../tests/unit/editor.test.ts) exercise schema round-trip through the actual y-tiptap conversion, concurrent insertions/deletions/formatting, grouped and reordered binary updates, delayed causal predecessors, differential repair and repeated synchronization, duplicate application, undo plugin origin filtering, document isolation, unsafe URLs and invalid or excessive content. Convergence checks compare ProseMirror node equality, validated structure and Yjs snapshots (client clocks and deletion sets). The 100 seeded three-replica schedules and 1,000 duplicate deliveries are iterations within the distinct tests. The actual Collaboration undo plugin preserves peer text through local insertion, deletion and formatting undo/redo. The PostgreSQL-backed case verifies the active metadata generation and same role matrix, foreign lookup denial, PATCH body-field rejection, archived resource denial and recovery as a new empty generation. This is local replica and metadata evidence. Durable receipts and network transport remain future acceptance.

The resumption retains the existing implementation and test history. Comparing literal `test()` names in all baseline test files against the current files confirmed that all 69 original names remain, with no missing cases. The cumulative suite now defines 78 distinct cases (13 unit, 46 integration and 19 browser), nine more than the baseline. The interrupted run had completed Chromium, but Firefox's synthetic paste failed to expose its clipboard payload. The browser fixture now supplies the readable clipboard interface to the event and asserts that the paste was handled. The application paste sanitation and transaction validation are exercised unchanged. Native operating-system clipboard and assistive-technology behavior still require manual acceptance.

### Browser workflows and accessibility

| Engine | Final full-suite executions | Runtime | Automated accessibility |
| --- | ---: | ---: | --- |
| Chromium 161.0.8219.4 | 19/19 | 2.1 min | Zero axe violations in scanned states |
| Firefox 162.0.1 | 19/19 | 2.5 min | Zero axe violations in scanned states |
| WebKit 27.2 | 19/19 | 2.2 min | Zero axe violations in scanned states |

The resumed full matrix exited successfully. Together with the passing 13 unit and 46 integration tests from the implementation session, all 78 distinct automated cases pass. The 57 final browser executions consist of 54 executions of the 18 baseline scenarios and three executions of the new editor case. Intermediate focused runs, 100 random seeds, 1,000 duplicate deliveries and 60 benchmark samples are separately recorded. The complete resumed browser output is local at `.local/phase5a-resumed-browser.log`.

The new browser case exercises real synthetic account registration, workspace and document creation, keyboard bold/italic/underline, strikethrough, heading and paragraph toggles, whole-document blockquote and code-block toggles, bullet/ordered/task lists and task checkboxes. It tests toolbar arrow navigation, pressed state, link-dialog focus and safe URL validation, keyboard and toolbar history, malicious HTML and oversized input rejection, and absence of external requests to pasted resource URLs. The existing workspace scenario verifies the Viewer read-only surface and editor teardown on membership revocation. Navigation cases verify cancel and accept loss warnings, new blank replicas on repeated document switching, account/workspace and generation isolation, reload loss, archived document denial and recovery into a fresh empty generation. The baseline error and delayed-response checks remain intact.

Accessibility uses the existing axe WCAG 2.0, 2.1 and 2.2 A/AA tags, including the corrected task-checkbox target size. The editor scenario checks 320, 768, 1440 and 1920 CSS px in both light and dark themes, the 44 px formatting-control widths, visible focus, reduced motion, and 200% root-text reflow at 320 and 768 px. The native clipboard and manual screen-reader and visual acceptance remain outstanding.

The [local review gallery](../.review/phase-5a/index.html) contains ten actual Chromium PNG captures for the blank editor, task list, link dialog, rich text, four width/theme combinations, independent workspace and Viewer. The screenshots use synthetic data, with no invitation links, credentials or private content. All ten image references resolve. The narrow dark, desktop light, task and Viewer screens were inspected during development review. Human visual acceptance remains open. The cumulative Chromium regression writes older phase capture filenames as well. The 58 original Phase 1–4 screenshot/gallery files were restored from the pre-run backup and verified by matching SHA-256 hashes, preserving earlier review history.

### Local editing performance

The browser scenario pastes a representative 59,538-byte synthetic text body across 256 paragraphs, then measures 20 single-character insertions per engine. The elapsed interval starts at `beforeinput` and ends at the second animation-frame callback, a conservative approximation of input-to-next-paint. Median uses the two middle sorted observations, and p95 uses the nearest rank. The browser suites run with two Playwright workers on the local workstation.

| Engine | Text body bytes | Samples | Median (ms) | p95 (ms) |
| --- | ---: | ---: | ---: | ---: |
| Chromium 161.0.8219.4 | 59,538 | 20 | 24.3 | 24.8 |
| Firefox 162.0.1 | 59,538 | 20 | 18.0 | 20.0 |
| WebKit 27.2 | 59,538 | 20 | 16.0 | 21.0 |

All 60 final samples belong to three engine executions of the same distinct editor scenario. The earlier focused Chromium result was 20.9 ms median and 23.4 ms p95. The final p95 values remain under the N08 local reference target of 50 ms in this synthetic workload. Full remote paint, sustained multi-writer load and production-scale capacity require P5D measurements. Toolbar rendering subscribes to selected formatting and undo state, and the browser loop verifies disposal of editor, Y.Doc and undo manager. No heap-retention profiling or production room lifetime evidence has been collected.

### Database and resource cleanup

After all three final browser runners exited, read-only `psql` inspection through `docker compose --env-file .env -f infra/compose.yml exec -T test` identified the intended `syncharbor_test` database on PostgreSQL 17.12. The persistent test database still has three completed migrations. There are zero databases matching the wrapper's `syncharbor_check_` disposable naming convention, and no listeners remained on review ports 4417 or 4418. The named test service was then stopped cleanly (exit 0) and port 55474 was free. The existing development service remained stopped. The fourth migration has passed fresh and seeded disposable upgrade/repeat tests. No persistent schema deployment was authorized or performed. All three environment files and both persistent volumes were preserved.

## Changed-file inventory

| Area | Files |
| --- | --- |
| Dependency graph and shared schema | `package-lock.json`, `apps/web/package.json`, `packages/editor/package.json`, `packages/editor/index.ts` |
| Real editor and workspace UI | `apps/web/src/DocumentEditor.tsx`, `apps/web/src/editor-paste.ts`, `apps/web/src/temporary-content.ts`, `apps/web/src/editor.css`, `apps/web/src/DocumentsWorkspace.tsx`, `apps/web/src/Workspaces.tsx`, `apps/web/src/workspaces.css` |
| Tests | `tests/unit/editor.test.ts`, `tests/integration/workspaces.test.ts`, `tests/browser/workspaces.spec.ts` |
| Project guidance | `AGENTS.md`, `README.md` |
| Architecture and contracts | `docs/API_DESIGN.md`, `docs/ARCHITECTURE.md`, `docs/AUTHORIZATION.md`, `docs/DATABASE_DESIGN.md`, `docs/DECISIONS.md`, `docs/DEVELOPMENT_ROADMAP.md`, `docs/FRONTEND_DESIGN.md`, `docs/REQUIREMENTS.md`, `docs/SECURITY.md`, `docs/SYNCHRONIZATION.md`, `docs/TESTING_STRATEGY.md` |
| Evidence, continuity, learning | `docs/PHASE_5A.md`, `docs/HANDOFF.md`, `docs/PROGRESS.md`, `docs/TECHNICAL_LEARNING.md` |

Ignored local review artifacts are `.review/phase-5a/index.html` and its synthetic screen captures. The application-generated builds, dependency cache, disposable migration staging directories and test output remain ignored. Historical Phase 1–4 gallery captures are preserved.

## Phase 5B prerequisites

1. Review this checkpoint and obtain explicit approval. Preserve the original F07/F08/F09/F13/F14/F26 acceptance criteria. Human visual and assistive-technology review and hosted CI remain pending.
2. Design and verify a server-owned validated checkpoint for the P4 empty baseline and the same schema/fragment version, including safe migrations and fresh/seeded upgrade tests. No blank per-client seed may be admitted into a shared generation. Obtain separate approval for persistent migration deployment.
3. Specify the native WebSocket upgrade and binary wire format, exact Origin, authenticated session, membership/role, active lifecycle, generation and schema checks, and bounded join/update/egress. Keep the existing session/workspace transaction fence and single backend.
4. Validate incoming candidate updates on an isolated replica with explicit size, CPU, structure and complexity limits. Prove missing struct and delete-range detection or a safe supported repair mechanism. Differential repair must include changes created by formatting cleanup. Refuse viewer/foreign/revoked/archived/stale-generation changes before room mutation or disclosure.
5. Agree on the handoff to P5C for stable operation IDs, immutable update bytes, durable append/receipt/head ordering and restart/catch-up. Do not report server acceptance until authorized commit exists. Preserve lifecycle and cleanup tests, revisit transport limits and repeat archive recovery with populated generations.

## Demonstration and Git review

Open the [Phase 5A gallery](../.review/phase-5a/index.html) for immediate local review. For a disposable live browser demonstration, use the Node 24 PowerShell setup in the [README](../README.md), inspect the named Compose project and ensure 4417/4418 are available. Start the existing test service using `docker compose --env-file .env -f infra/compose.yml start --wait test`, run `npm run build` and `npm run test:browser -- --project=chromium --grep "temporary rich text"` with the documented local npm CLI. Append `--headed` to the browser arguments to watch the automated synthetic flow. The wrapper provisions and removes only a disposable database. After the run, stop only the test service if it is no longer needed. The persistent development UI requires separate authorization to apply the already reviewed fourth migration, then the README's local development commands and synthetic account/workspace demonstration.

The local and live remote `main` refs match `84abab4`. Git reports 23 modified tracked files, eight new untracked files, and zero staged files. No commit or push occurred. Hosted GitHub Actions verification remains unavailable through the available tooling. The local checks establish the evidence for this review gate. Recommended commit message after human review and separate authorization is `feat: add temporary rich-text editor and Yjs foundations`. Actual additional expenditure is ₹0.
