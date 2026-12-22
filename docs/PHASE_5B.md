# Phase 5B · secure WebSocket collaboration

**Review checkpoint · 22 December 2026.** The attached Phase 5B request explicitly authorized temporary authenticated network collaboration on SyncHarbor main at `e819c3430fa4b525e7a34aa2f784ad448c31ca9a`. Initial Git status was clean, local origin/main and the live remote ref matched. The user separately confirmed the minimal `ws` and type declaration installation after the automatic approval reviewer requested explicit approval. No staging, commit, push, publishing, provisioning or expenditure occurred. Phase 5C requires explicit independent approval. The Phase 5 exit remains open.

## Requirement coverage

| Requirement | Implemented outcome | Remaining acceptance |
| --- | --- | --- |
| F07 | Existing local rich-text history, toolbar, schema and one editor lifetime continue over authenticated network updates. | Integrated Phase 5 regression and human review. |
| F08 | Independent authorized writers exchange real binary updates and viewers receive read-only shared content. | Final integrated Phase 5 acceptance. |
| F09 | Deferred to P5D. | Named presence, selections, carets and expiry. |
| F13 | Temporary room candidate validation and binary differential convergence, including delayed dependencies and formatting cleanup. | Durable rebuild, compaction and recovery convergence. |
| F14 | Temporary duplicate application and dependency repair. | Stable operation IDs, durable receipts, immutable bytes, restart and duplicate effect invariants. |
| F26 | Connecting, Connected, Synchronizing temporary state, Temporary collaboration active, Disconnected, Reconnecting, Access revoked and Temporary state lost or unavailable. | Durable server and device confirmations and later offline paths. |

The affected trust boundaries are the browser-to-API upgrade, per-frame current session and role, workspace-scoped room and generation, untrusted binary payload, and per-recipient protected egress. The fallback is an explicit unavailable or disconnected editor with no durable save assertion. Existing resource metadata remains server-owned and the only body write path is the temporary CRDT room. Archive and recovery retain the established generation barrier.

| Quality target | Phase 5B evidence and remaining scope |
| --- | --- |
| N01 | Real PostgreSQL origin, tenant, session, generation, role, lifecycle and egress denials, including a contended downgrade. |
| N03 | The 100 deterministic model schedules and the real network delivery/repair scenario verify supported content and snapshot equality, with durable recovery trials required in later checkpoints. |
| N04, N05 | Restart-safe confirmed edits and durable receipt idempotency remain P5C acceptance. Temporary duplicates and reordering are exercised here. |
| N08 | Local and remote measurement samples below, including over-target runs and repeat conditions. |
| N13 | Bounded binary admission, pending dependencies, queue and egress limits, real paused slow-consumer rejection and 100 socket lifecycles. The retention test advances the expiry clock after confirmed peer cleanup and attempts a real epoch-bound rejoin. |
| N06, N07, N15 | Cumulative automated accessibility, themes, responsive layout, keyboard editing and focused browser reruns. Human review remains open. |

## Transport, room and lifecycle

[Collaboration](../apps/api/src/collaboration.ts) attaches the MIT `ws` 8.23.4 server to the same Nest HTTP listener in no-server mode. Browser code uses native WebSocket, with Vite proxying the dedicated path in both development and preview. TypeScript uses `@types/ws` 8.18.2. Yjs stays at 13.6.33, and Tiptap stays at 3.35.3. See the [dependency decision](DECISIONS.md#phase-5b--websocket-transport-and-temporary-state) and [complete protocol](SYNCHRONIZATION.md#phase-5b-temporary-network-protocol).

```mermaid
sequenceDiagram
  participant A as Editor A
  participant G as Nest WebSocket room
  participant P as PostgreSQL
  participant B as Editor B or Viewer
  A->>G: Upgrade with cookie, exact Origin, protocol v1
  G->>P: Verify live session
  A->>G: Join scope and current generation
  G->>P: Account then workspace fence, live grant and resource
  G-->>A: Room epoch, write capability, full initial state
  B->>G: Independently authenticate and join
  G-->>B: Authorized room state
  A->>G: Binary local update
  G->>P: Fence and reauthorize mutation
  G->>G: Validate isolated candidate and integrate temporary state
  G->>P: Reauthorize each recipient under its fence
  G-->>B: Difference with vector and delete ranges
  G-->>A: Difference with cleanup deletes
  A->>G: Authorized bounded repair if needed
  Note over G: Room state and epochs exist in process memory
```

A scope consists of verified session, grant revision, workspace, document and generation. Room creation and a single server paragraph seed occur synchronously while holding the workspace row fence. Concurrent connections therefore share the same Y.Doc and epoch. A connection queue serializes its frames, and each integration holds the common database fence across synchronous candidate validation and room swap. This conservative workspace serialization also coordinates role changes, archive and deletion. Different workspaces can proceed independently. No network waits occur inside the lock. The mutation transaction finishes before recipient work is scheduled. Every recipient independently obtains its account and workspace fence, rechecks access and sends while holding that fence. There is no durable content write or receipt. HTTP mutations trigger prompt subscription revalidation, and heartbeat handles idle expiry. Revocation that commits before an update or delivery forbids that operation. Previously queued bytes cannot be recalled.

The empty room is retained for two minutes after its final connection leaves. Rejoining with a still-valid epoch obtains its state. A reconnect to an evicted or different room fails explicitly. Fresh joins can establish a new empty room from the verified Phase 4 marker. On transient loss the browser freezes editing and retries with bounded exponential delay and jitter. Its scoped Y.Doc remains in memory during socket-only reconnect. Access revocation, identity change and resource/generation changes destroy the old view. Graceful gateway shutdown closes peers with 1001 and allows up to 250 ms for the close handshake before terminating slow sockets, then destroys rooms and the heartbeat interval.

## Admission, validation and repair

The existing opaque HttpOnly cookie maps through the same hashed session lookup as HTTP. The upgrade requires exact configured Origin, path, version and subprotocol. Join repeats the session and scope checks, including current generation, schema, empty marker, active grant and lifecycle. REST CSRF checks remain in place, while the upgrade uses exact Origin and current cookie identity. For HTTPS, the loopback backend must receive TLS directly or through a trusted local proxy that overwrites the forwarded scheme. No query credentials are accepted. Viewers can receive state and request a vector difference. Both update and repair require current edit permission.

[Candidate validation](../apps/api/src/collaboration-content.ts) decodes bounded Yjs v1 frames, rejects trailing bytes, unsupported types and root names, bounds history and decoded structs, and applies to a separate doc. [Schema validation](../packages/editor/index.ts) rejects unsupported XML nodes, unexpected attributes, invalid marks and unsafe links before allowing the candidate to become room state. Missing pending structs or delete ranges are required for admission. A temporarily unresolved update remains in its connection buffer, and Need base requests the relevant difference. Rejected bytes never replace the room. Decoder and validation work is synchronous. Byte, structure, history and queue limits bound the local workload, and adversarial CPU/memory stress beyond the tested envelope remains a production prerequisite.

The state frame pairs a Yjs vector and difference that includes delete ranges. Writers compare local snapshot clocks and deletion sets following remote-origin integration. Cleanup-generated deletes can require additional writer repair. The server's equal-snapshot comparison suppresses no-op broadcasts. The test uses seed 2 for concurrent formatting plus a deliberately delayed predecessor, and compares all replica snapshots as well as supported content. The 100 Phase 5A model schedules remain in the unit suite. Temporary update admission and network delivery have no durable acknowledgement meaning.

## Limits and operational controls

| Bound | Value |
| --- | --- |
| Handshakes | 8 in flight, 32 eligible attempts per second, three-second upgrade timeout |
| Connections | 48 total, four per account, first join deadline five seconds checked by heartbeat |
| Active and retained rooms | 24, 120 seconds idle retention |
| Incoming frame / update | 512 KiB / 256 KiB, compression disabled |
| Outgoing state / vector | 480 KiB / 16 KiB |
| Message rate | 80 frames per connection per rolling second window |
| Work queue | 32 items and 1 MiB per connection |
| Pending dependencies | Eight updates, 256 KiB total per peer |
| Body | 250,000 editor content size, 5,000 ProseMirror nodes, depth 16, supported schema |
| History | 20,000 structs, 512 Yjs clients and 480 KiB encoded room history, incoming clock/range bounds |
| Egress | 1 MiB buffered per peer, slow consumer terminated, coalesced delivery |
| Repair | Eight consecutive bounded attempts, no-op state suppression, per-frame rate and byte limits |
| Heartbeat and reconnect | Ten-second ping/pong and authorization sweep, six automatic retries capped at 15 s plus jitter |

Structured categories include connection, handshake denial, protocol and access rejection, room creation/eviction, slow consumer, resource-limit, repair-limit and shutdown. Event output is capped at ten entries per category per second. Payloads, credentials, IDs, private text and invitation tokens are excluded. The database owns durable metadata. Rooms retain bounded temporary content only in one application process.

## Local verification

Environment follows the [README](../README.md). Windows x64, local Node 24.24.0 and npm 11.21.3, PostgreSQL 17 in the named SyncHarbor test service, existing Playwright browser cache. The full browser and integration runs overlapped during part of verification, so these performance measurements are workstation samples under observed contention. No production scale claim follows.

The [local screenshot gallery](../.review/phase-5b/index.html) contains actual captures from synthetic accounts, including a mixed Chromium owner, Firefox editor and WebKit mobile viewer session, both themes, narrow layouts and the original editor controls. To reproduce the multi-user workflow, use the README disposable browser command with `--headed` and `--grep "three authenticated browser contexts"`. Each browser context authenticates independently, joins the owner-created document, converges on both peers' edits, receives viewer updates and tests reconnect and downgrade. Human visual and screen-reader acceptance, native clipboard testing and hosted CI are outstanding.

### Automated evidence

| Command | Observed outcome |
| --- | --- |
| `npm run build` | Passed. Lazy editor chunk size warning (approximately 542 kB uncompressed). The browser build was repeated after the provider disposal change. |
| `npm run typecheck` | Passed on the final implementation. |
| `npm test` | Passed, 13 distinct tests including the 100 preexisting deterministic Yjs schedules and 1,000 duplicate applications. |
| `npm run db:verify` | Passed seeded upgrade and repeat, fresh deployment and repeat, all four migrations in disposable databases. |
| `npm run test:integration` | Final isolated run passed 56 distinct cases (46 existing and ten additional), 41.16 s Vitest duration, including the reserved-root regression. Real socket and PostgreSQL paths tested. |
| `npm audit --audit-level=high` and `npm audit --omit=dev --audit-level=high` | Both passed with zero vulnerabilities. |
| `npm ls ws @types/ws yjs @tiptap/core @tiptap/y-tiptap prisma mysql2` | Passed, one deduplicated Yjs version, unchanged Tiptap and mysql2 override. |
| `npm run lint`, `npm run format:check`, `npm run secrets`, `git diff --check` | All passed on the final implementation and browser build. |

The ten added integration scenarios cover upgrade authentication and origin, concurrent room joins and three replicas, delayed dependencies and duplicate/formatting repair, scoped and malformed-frame denial and rejected-update isolation (including unsafe links, attributes, depth and size), contended role downgrade with active subscriptions, membership removal and document archive, three writable clients and a real paused slow consumer, connection termination during fenced update processing, expiry/logout/archive, targeted session revocation and credential rotation, epoch retention and per-account limits, and 100 sequential socket lifecycles and graceful shutdown. Related assertions are grouped within these distinct test cases. The final lifecycle case verifies zero tracked sockets, retained rooms and pending handshakes after shutdown. The network repair fixture uses a seeded LCG (seed 2) and separately sends a dependent deletion before its insertion. Reproduce via `npm run test:integration` in the local README environment.

### Browser evidence and timing

The full `npm run test:browser` run executed 20 distinct scenarios in each engine. Chromium passed 19, Firefox passed 19 and WebKit passed 20, for 58 of 60 executions. The focused three-scenario matrix (rich text, multi-user collaboration and document organization) subsequently passed three Chromium, one Firefox and three WebKit executions. The final targeted Firefox run passed all three after correcting the archive navigation and native validation fixtures. The mixed Chromium-led run and WebKit collaboration rerun each passed. After the reserved-root security fix, the final Chromium rich-text and mixed-engine rerun passed both cases again. Across these recorded runs, every one of the 60 distinct engine/scenario combinations has a successful execution. Initial focused Chromium verification had one pass and one test fixture failure before the full matrix. Total across full and focused browser runs is 73 successful and five failed executions, with all failed scenario/engine combinations subsequently passing. Scanned successful states had zero axe violations. The new collaboration test uses independent browser profiles and accounts, concurrent edits, local-only undo/redo, authorized read-only delivery, socket reconnection and enforced role downgrade. The mixed case uses three different browser engines in a single room.

Distinct automated cases total 89 (13 unit, 56 integration, 20 browser). All 78 baseline case names remain. The 100 seeded convergence schedules, 100 socket lifecycles, benchmark samples and browser re-executions are counted separately.

| Browser / workload | Samples | Median (ms) | p95 (ms) | Maximum (ms) |
| --- | ---: | ---: | ---: | ---: |
| Chromium local editing, 59,538 bytes | 20 | 21.6 | 23.2 | 24.0 |
| Firefox local editing, 59,538 bytes | 20 | 12.5 | 27.0 | 32.0 |
| WebKit local editing, 59,538 bytes | 20 | 24.5 | 36.0 | 36.0 |
| Mixed Chromium owner → WebKit viewer, input to remote paint | 10 | 125.3 | 155.9 | 155.9 |
| Firefox owner → Firefox viewer, input to remote paint | 10 | 131.5 | 216.0 | 216.0 |
| WebKit owner → WebKit viewer, input to remote paint | 10 | 117.0 | 160.0 | 160.0 |

Local samples measure beforeinput through two animation frames, with a representative 59,538-byte body. Remote paint samples use the sender's beforeinput timestamp and the viewer's mutation observer plus two animation frames, using same-workstation epoch clocks. The earlier mixed run's Playwright-inclusive polling p95 was 869.9 ms, above the 500 ms target. The direct paint reruns recorded the values above, with zero sample failures, within the N08 target (local p95 ≤ 50 ms, remote p95 ≤ 500 ms). An earlier direct mixed p95 was 227.3 ms. Concurrent three-replica convergence samples in the final passes were 292.4 ms mixed, 172.7 ms Firefox and 456.6 ms WebKit respectively. These small local samples and the initial outlier remain in the record. The WebKit overlapped full-suite local p95 was also 72 ms, above the 50 ms target, with the isolated targeted run measuring 36 ms. Longer and hostile-load trials remain open.

### Performance samples from the final isolated integration run

| Workload | Samples | Median (ms) | p95 (ms) | Maximum (ms) | Failures |
| --- | ---: | ---: | ---: | ---: | ---: |
| Authenticated connection handshake | 10 | 4.9 | 7.8 | 7.8 | 0 |
| Room initial full state | 10 | 24.9 | 30.2 | 30.2 | 0 |
| Three writable peer propagation | 20 | 111.7 | 130.4 | 166.0 | 0 |
| Formatting differential repair (seed 2) | 1 | 203.8 | 203.8 | 203.8 | 0 |
| Three simultaneous handshakes and joins | 1 | 158.2 | 158.2 | 158.2 | 0 |

The benchmark builds 220 synthetic paragraphs with 71,001 bytes of final encoded CRDT state and rotates 20 editing samples across three authorized independent writers. RSS changed by +13,078,528 bytes and JavaScript heap usage by +29,671,800 bytes over this process sample, which includes validation allocations, test-fixture replicas and garbage-collection timing. An earlier isolated run reported +2,838,528 RSS and −67,456,456 heap, illustrating measurement variability. These process deltas cannot isolate per-room retained heap. The 20-sample network propagation p95 falls within N08's 500 ms remote target, while browser input-to-visible testing is recorded separately. Repair's single sample includes waiting for converged snapshots and is insufficient to establish a distribution. Durable acknowledgement latency is a P5C measurement.

### Failures and corrections during verification

- The initial delayed-predecessor fixture chose a random operation that could have independent dependencies. A deterministic insertion/deletion pair now ensures Need base is exercised before the seed 2 concurrent formatting schedule. Corrected archive and role-change HTTP status assertions to the existing endpoints' actual contracts.
- The intermediate malformed frame run received abrupt close 1006 because a new error callback terminated a socket before the transport could return 1009. Allowing the WebSocket library to close restored the intended oversized-frame behavior. The retention fixture now waits for server-side peer removal before advancing its expiry clock. Rate counters use monotonic time, independent of the wall-clock retention test. All real socket cases passed in the final isolated integration run.
- An overlapping browser and integration run had two earlier identity test failures (registration timeout followed by a throttled duplicate-registration assertion). The same 55-case integration suite subsequently passed in isolation, with no throttle or test validation changes.
- An initial full Chromium run reloaded a document immediately after local input and sometimes lost the update before temporary room integration. The fixture now observes the actual room body from a separate tab before asserting same-room reload retention. This is an important distinction in the temporary protocol. Firefox had one earlier document metadata journey timeout, so the affected workflow is repeated. Browser full-run and rerun results are recorded separately.
- In Firefox, revocation disposed the editor before the archive command finished navigating to the document list. The archived-route probe now waits for the actual confirmed metadata transition and list route before testing the unavailable document. A separate Firefox native name-validation tooltip interfered with the valid submit after testing invalid names. The fixture asserts cleared `validationMessage` and exercises the native Enter submission. Both journeys passed on final Firefox rerun with validation preserved.
- A standalone synthetic probe reproduced a supported-root type-confusion edge. A separate Y.Map named `body` could add a hidden root attribute that was absent from the visible XML traversal. The candidate now refuses root map attributes and checks the Yjs map keys of supported XML nodes, including deleted keys. The real socket rejection matrix includes the same crafted update. This adds another pinned Yjs internal structure check alongside pending dependency detection.

## Changed-file inventory

| Area | Files |
| --- | --- |
| Backend | `apps/api/package.json`, `apps/api/src/app.ts`, `apps/api/src/security.ts`, `apps/api/src/workspaces.ts`, `apps/api/src/workspace-access.ts`, `apps/api/src/collaboration.ts`, `apps/api/src/collaboration-content.ts` |
| Browser | `apps/web/src/DocumentEditor.tsx`, `apps/web/src/DocumentsWorkspace.tsx`, `apps/web/src/collaboration.ts`, `apps/web/src/temporary-content.ts`, `apps/web/vite.config.ts` |
| Shared contracts and dependencies | `packages/contracts/package.json`, `packages/contracts/collaboration.ts`, `packages/editor/index.ts`, `package-lock.json` |
| Tests | `tests/integration/workspaces.test.ts`, `tests/browser/workspaces.spec.ts` |
| Guidance and architecture | `AGENTS.md`, `README.md`, `docs/ARCHITECTURE.md`, `docs/API_DESIGN.md`, `docs/AUTHORIZATION.md`, `docs/DATABASE_DESIGN.md`, `docs/SECURITY.md`, `docs/SYNCHRONIZATION.md`, `docs/FRONTEND_DESIGN.md`, `docs/REQUIREMENTS.md`, `docs/DEVELOPMENT_ROADMAP.md`, `docs/TESTING_STRATEGY.md`, `docs/DECISIONS.md` |
| Continuity and learning | `docs/PHASE_5B.md`, `docs/HANDOFF.md`, `docs/PROGRESS.md`, `docs/TECHNICAL_LEARNING.md` |
| Ignored local review | `.review/phase-5b/index.html` and 13 screenshots |

## Phase 5C prerequisites and remaining risks

Implement approved persistent checkpoint and tail storage, stable operation identity and immutable payload binding, transactional append plus receipt plus head advance, commit-before-acknowledgement and commit-before-durable-broadcast, contiguous catch-up, dependency repair, restart reconstruction, checkpoint verification and compaction. Treat unknown commit results as requiring durable reread. Yjs client clocks are untrusted merge identifiers. A currently authorized writer can submit supported content under its authenticated scope, and P5C must bind operation bytes, author and lineage independently for durable acceptance. Design an explicit authorized transition from the temporary room epoch to durable generations, with no assumption of preserved temporary edits. Repeat populated archive/recovery, revocation and restart tests before phase exit. Presence follows in P5D. Offline storage follows in P6. One process and one room registry are the current scope. Hosted CI, production TLS and adversarial-load review remain pending.

Persistent migration 0004 deployment remains gated. The read-only final query of the original SyncHarbor test database returned three completed migrations and zero disposable `syncharbor_check_` databases. The development service remained stopped throughout this work. The named test service was stopped after verification. The 71 prior review files were restored from their verified backup byte-for-byte, and the Phase 5B gallery contains 13 new screenshots and its HTML index.

The final live `origin/main` ref still matched local HEAD and the tracking ref at `e819c3430fa4b525e7a34aa2f784ad448c31ca9a`. The worktree contains 29 modified tracked files and six new untracked files, with zero staged files. Hosted CI is outstanding, and the local changes have no corresponding hosted run. The GitHub CLI was unavailable on this workstation. Actual additional expenditure ₹0. Suggested commit message after human review and authorization is `feat: add secure temporary WebSocket collaboration`.
