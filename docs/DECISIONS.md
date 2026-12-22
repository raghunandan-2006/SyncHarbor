# Decision record and compatibility review

## Phase 5B · WebSocket transport and temporary state

Selected `ws` 8.23.4 (MIT, Node >=10, no mandatory runtime dependencies) and `@types/ws` 8.18.2 (MIT, depends on existing `@types/node`). Both were explicitly approved after inspecting registry metadata and advisories. Optional native peers `bufferutil` and `utf-8-validate` are unnecessary with the existing Node 24 runtime. The 8.23.4 release fixes two December 18 high-severity DoS advisories in frame processing and decompression. Installation used strict peer checks and disabled install scripts. The existing Tiptap 3.35.3, Yjs 13.6.33 and mysql2 3.25.0 override stay pinned. Sources [ws release](https://github.com/websockets/ws/releases/tag/8.23.4), [advisories](https://github.com/websockets/ws/security/advisories), [package](https://www.npmjs.com/package/ws).

Use `ws` in `noServer` mode on the existing Nest HTTP server with explicit upgrade authorization. Browser native WebSockets remove a frontend transport dependency. A Nest gateway adapter would add packages and still require application-specific session, scope and binary validation. A hosted collaboration provider introduces external state and cost, and a hand-written RFC 6455 parser increases security and maintenance risk. The chosen transport permits bounded payload, compression disablement, ping/pong and buffer checks with one backend and ₹0 additional cost.

Process-local room epochs make temporary state loss detectable on reconnect. The existing PostgreSQL account/workspace locks serialize integration and authorization transitions, with no distributed locks. Isolated candidate cloning and resulting schema validation trade CPU and memory for rejection safety. Current Yjs APIs expose snapshot equality and differential encoding, while explicit pending-store inspection relies on pinned Yjs implementation fields. The exact version and deterministic reorder tests guard this compatibility. P5C must revisit operation identities, admission/commit ordering, persistence and checkpoint reconstruction. See [Phase 5B evidence](PHASE_5B.md).

## Phase 5A · editor foundation

| Decision | Rationale and alternatives |
| --- | --- |
| Tiptap 3.35.3, its matching ProseMirror bundle and collaboration extension, y-tiptap 3.3.3, Yjs 13.6.33 | The npm registry metadata declares MIT licenses and compatible React 19, matching Tiptap core/PM peers and Yjs ^13.6.13. Pin the direct versions, verify the resolved graph and audit. No hosted editor, transport or presence provider is required for this checkpoint. |
| Shared schema version 1, named `body` fragment | Reuse the same configured schema in the browser and deterministic model tests. Limit nodes and marks, heading levels, document complexity and link protocols. Validate rich text before local transactions enter the binding. Future server validation must independently validate isolated binary updates and enforce bounds. |
| One disposable replica per authorized route identity | Scope by account, session, workspace, grant revision, document and generation. A metadata rename preserves the replica. Navigation, access failure and lifecycle changes dispose it. No content REST command, browser storage or provider is added. The temporary blank document is independent of the future server-seeded checkpoint. |
| Collaboration undo manager | Disable StarterKit UndoRedo. The binding tracks its own local transaction origin, with a 500 ms default capture window. Applying a remote test update with an explicit origin excludes it from local undo history. |
| Explicit temporary status and loss warning | In-memory edits may disappear on leaving the document, reloading, losing access or connectivity. Browser unload and voluntary navigation warnings minimize accidental loss. Durable states require later protocol and storage work. |

The user approved the Phase 5A dependency installation on 22 December 2026. The original Phase 5 requirements and review targets stay in force. [Tiptap Collaboration](https://tiptap.dev/docs/editor/extensions/functionality/collaboration), [Tiptap configuration](https://tiptap.dev/docs/editor/getting-started/configure) and [Yjs update API](https://docs.yjs.dev/api/document-updates) guide the integration. Actual additional expenditure is ₹0.

The model tests revealed merge-generated formatting cleanup that can leave equal logical documents with divergent deletion sets until additional differential exchanges occur. Preserve the bounded repair experiment and snapshot equality checks as P5B regressions. The later provider must handle causal closure and cleanup differences without bypassing authorization, generation checks or durable acceptance. See [the synchronization finding](SYNCHRONIZATION.md#differential-repair-finding).

## Phase 4 · document organization and recovery

| Decision | Rationale and alternatives |
| --- | --- |
| Adjacency-list folders with composite parent foreign keys | One edge per folder, same-tenant enforcement in PostgreSQL, bounded recursive validation. Materialized paths require rewriting descendants, closure tables multiply edges, and nested sets require interval maintenance. Eight levels and the local workload favor the simpler representation. |
| Existing workspace lock for hierarchy and lifecycle commands | Serializes concurrent moves, archive, grant changes and creation across requests. This can increase contention under high activity. Measure before considering finer fences. No Redis or additional locking service needed. |
| Reversible archive, empty-folder rule | Preserves independently archived children and their attribution. The approved transaction rule counts archived children and refuses nonempty removal. No additional cascade marker or permanent deletion is needed. Recovery uses the current original parent or the root. |
| Immutable empty generation records | Each document starts at head zero, and recovery increments generation within the same commit. The logical empty marker has no rich-text dependency. Phase 5 must migrate to validated Yjs checkpoint bytes and verify populated recovery. |
| Bounded metadata tree | Cap workspace collections at 500 folders and 2,000 documents including Trash. Two indexed queries return a full authorized snapshot, supporting client breadcrumbs, disclosure rendering and shared filtering. Large collections consume bandwidth and memory. Pagination can be added when evidence requires larger workspaces. |
| Confirmed frontend mutations | Keep server authority and query invalidation, with no optimistic mutation queue. In-memory queries partition by session and grant, with cross-tab hints and polling. |

The Phase 4 feature implementation uses the existing dependency set. No additional services or expenditure were introduced.

On 22 December, both the full and production-graph npm audits reported the newly updated [mysql2 advisory GHSA-f763-mv98-7rv9](https://github.com/advisories/GHSA-f763-mv98-7rv9). The installed 3.24.4 driver was a transitive dependency of Prisma 7.10.1. The affected path requires a MySQL connection with a specific SQL mode. SyncHarbor's Prisma schema and runtime use PostgreSQL with the pg adapter, and no application code imports mysql2. The automatic audit fix proposed a breaking Prisma downgrade to 6.19.3, which would jeopardize the tested migration and ESM baseline.

The user explicitly approved installation of a narrowly scoped override from Prisma 7.10.1 to mysql2 3.25.0. The first strict install recognized the override but retained the previous locked package. A targeted `npm update mysql2 --ignore-scripts --strict-peer-deps --fund=false` applied the patch and removed its now-unused named-placeholders dependency. No other package version changed. The patched graph reports 0 vulnerabilities in both audits and `npm ls mysql2 prisma` resolves the intended versions without invalid peers. See [Phase 4 verification](PHASE_4.md) for the rerun results. Cost ₹0.

## Phase 3 addendum · 2026-12-21

| ID | Choice | Evidence and trade-off |
| --- | --- | --- |
| D21 | Composite membership primary key, enum and partial owner index, deferred owner constraint triggers. | Prevent duplicate grants and ownerless commits even at the database boundary. The trigger adds commit work. Soft removal preserves attribution and revisions. |
| D22 | Reuse account fence, then lock a membership-scoped workspace row for reads and writes at Read Committed isolation. | Simple ordering and current authority for invitation, membership, lifecycle and ownership races. The locked-foreign-workspace regression demonstrated why preliminary scope must precede locking. The policy is repeated after the fence. Contention is scoped to one workspace or acting account. Evaluate shared read locks or narrower fences only with measurements. |
| D23 | Preserve bearer links from the approved invitation contract. | Tokens are random, hashed, single-use and short-lived. A forwarded invitation remains a capability under the design. Named verified invitations and email delivery require later scope approval. Archive revokes pending invitations to prevent unexpected activation when reopening. |
| D24 | WorkspaceEvent as a scoped insert-only writer, separate from identity telemetry. | Domain changes and durable events share a transaction. Runtime cannot query audit content. Later Phase 8 can authorize a restricted event reader. |
| D25 | Workspace view and role revisions, account/session/workspace Query keys, abort signals and online revalidation. | Real workspaces use a separate route linked from account and preview navigation. In-memory invitation secrets and data are discarded on view transitions. Polling may briefly display previously authorized metadata until revalidation. |
| D26 | Reuse existing dependencies and disposable wrapper, with real PostgreSQL constraints and tests. | No additional packages, hosted services or costs. Collections are simple arrays for the current membership workload. Generic command receipts, pagination and RLS require further reviewed work. Commands use explicit user actions, revision checks where needed and no automatic retries. |

## Phase 2 addendum · 2026-12-19

| ID | Choice | Evidence and trade-off |
| --- | --- | --- |
| D16 | Use Node 24.24.0 crypto.argon2 and a single explicit PHC format. | No new native package. The Node API is release-candidate level. Pin the runtime and keep verification tests. [Cost and limits](SECURITY.md) and [measurements](PHASE_2.md) justify 64 MiB and bounded concurrency. |
| D17 | Separate random migration and runtime credentials per cluster. Prisma deploys reviewed transaction SQL with column grants. | The first failing registration proved ORM default writes exceeded the grant. Use a parameterized email-only insert and database defaults. No shared administrator connection, schema push or reset. |
| D18 | Account-scoped advisory locks, credential revisions, current-password confirmation within change and server-side cookie revocation. | No extra reusable reauthentication token or JWT. The account lock adds contention but keeps issuance and credential replacement ordered. P3 needs additional scoped locking and ownership confirmation. |
| D19 | One process, bounded memory throttles and explicit loopback test ports 4417 and 4418. | Preserves occupied development ports, keeps tests isolated and avoids Redis. Limits reset at process restart. [Evidence](PHASE_2.md) covers the three browser engines. No new packages, installations or spend. |

The earlier baseline follows.

**Phase 1 decisions · 2026-12-19.** See the [installed matrix and experiments](PHASE_1.md).

| ID | Choice and evidence | Cost and alternative |
| --- | --- | --- |
| D16 | Keep Node 24.24.0 project-local beside the system Node 26. npm strict peers and a clean lockfile build passed. Compile Nest with tsc and test emitted ESM to preserve metadata. | Extra compile time avoids a second decorator transformer and a system runtime change. |
| D17 | Use matching Prisma 7.10.1 packages, native pg adapter and model-free schema. Pin Effect 3.22.6 under @prisma/config following [GHSA-7589-6fvf-x4pw](https://github.com/advisories/GHSA-7589-6fvf-x4pw). Generation, real probes and audit passed. | Review this override on each Prisma update. A forced downgrade to Prisma 6 would reverse the approved adapter decision. |
| D18 | Native dialog, disclosure, select and explicit link tab stops. React handles local state. Hash navigation supports Back without server rewrites. Lucide supplies icons. CSS and a seeded canvas supply the identity. | Keyboard regression checks replace dependence on a large UI kit. Revisit routing at the first protected route boundary. |
| D19 | Test the UI in Playwright with axe and production assets. Use Vitest for pure and HTTP tests. CI pins checkout and setup-node commits. | Real engines add download and run time. No separate simulated DOM or paid service. |
| D20 | Use pre-existing project volumes with postgres:17-bookworm, fixed loopback bindings and generated passwords. The runtime database user is the local bootstrap role for each health-only database. | The image tag can move. Record the digest on setup. Split privileges and prove migration safety before identity storage. |

### Phase 0 research record

**Reviewed 2026-12-19 · planning baseline.** The choices below favor a small, independently demonstrable system. Official reference checks establish documented support, not that any particular lockfile builds. Recheck supported releases, security advisories, licenses, Node engines, peer ranges and actual target OS in P1 and before deployment.

## Baseline choices

| ID | Decision and reason | Cost, alternative and reconsideration trigger |
| --- | --- | --- |
| D01 | React 19 + strict TypeScript 5.9, Vite 8 SPA. The editor is highly interactive; shared protocol types and a small static shell fit offline navigation. | Runtime validation is still required. No SSR framework until public SEO or rendering needs outweigh a second runtime model. |
| D02 | Tailwind CSS 4 via its Vite integration, CSS custom properties, semantic components and native controls. | Utilities do not confer accessibility. Avoid a prefabricated dashboard kit. Verify focus, contrast, browser support and both themes. |
| D03 | TanStack Query 5 for online metadata caching, invalidation and bounded retries. React state/context for view-local UI. **Do not start with Zustand.** | Neither query persistence nor a global store is the document journal. Consider Zustand only for demonstrated cross-panel UI complexity, never a second editor model. |
| D04 | Tiptap 3 open-source React editor, shared schema, Collaboration and CollaborationCaret, Yjs 13 candidate with compatible awareness bindings. | Headless tooling gives design control but requires schema compatibility, caret-provider tests and validation. Avoid hosted/pro extensions and custom merge algorithms. Pin one compatible Yjs copy. |
| D05 | IndexedDB for transactional local updates, outbox and receipts; service worker and Cache Storage only for static assets; BroadcastChannel for hints. | localStorage is synchronous and not suited to binary journals. Evaluate y-indexeddb as a reference, not a second independent writer: its persistence alone does not give atomic app-specific pending state and server receipts. |
| D06 | Latest patched Node 24 LTS **at least 24.15**, native ESM, NestJS 12 modular monolith. Module boundaries, guards, injection and test seams justify the framework. | More structure than bare HTTP. Validate decorator metadata in both build and tests, ESM imports and generated Prisma client. Do not split services for résumé value. |
| D07 | Versioned REST for resource commands and reads; native WebSockets via Nest and ws for document updates and presence. | REST alone cannot stream low-latency edits. A thin provider costs protocol work but permits commit acknowledgements and access fencing. Do not treat a stock relay as durable storage. No Socket.IO client/server mismatch. |
| D08 | PostgreSQL 17 candidate, Prisma ORM 7 with matching client, PostgreSQL driver adapter and pg. Relational constraints, transactions, binary storage and full-text search in one system. | Some locks, indexes, triggers and migrations need reviewed SQL. Avoid SQLite for concurrent-write acceptance tests, separate search services and duplicate JSON truth. |
| D09 | Opaque database-backed sessions, not long-lived bearer JWTs. Use vetted Argon2id and same-origin cookies. | Revocation requires state reads, accepted for immediate control over open sockets. No client-held long-lived access token. |
| D10 | No Redis or Pub/Sub initially. One room host plus durable PostgreSQL catch-up. | Revisit on measured multi-instance need. Redis Pub/Sub can lose a message; use it only as a wakeup with durable recovery and cross-instance authorization. |
| D11 | No BullMQ initially. Keep required effects in the command transaction and rebuild optional projections with a bounded database scan. | BullMQ adds Redis, worker operations and retry/idempotency design. Revisit for proven backlog, long-running approved file processing or external delivery needing independent retry. |
| D12 | Docker and Docker Compose for isolated, reproducible integration environments; GitHub Actions for proposed CI. | Use only after approval and a resource-isolation check. Local processes remain an alternative. Cap CI minutes and never make publishing a side effect of testing. |
| D13 | Vitest for web, protocol and Nest ESM tests with Nest testing utilities; Playwright for real multi-context browser flows. **No parallel Jest suite.** | Jest is viable, especially for existing CommonJS Nest projects, but adds another transformer/configuration surface. Reconsider only after a documented runner incompatibility. |
| D14 | Generation-fenced restores, workspace roles, online-only metadata and opt-in offline content. | More restrictive than arbitrary offline writes; avoids silent resurrection and accidental permission merges. Require human selection across a generation change. |
| D15 | Same-origin single-instance demonstration, synthetic reset path and no paid dependencies on the critical path. | Free tiers change, sleep or disappear. Local demonstration is the fallback; no production availability or compliance claim. |

## Official checks and remaining proofs

| Source checked | Finding and consequence |
| --- | --- |
| [Node release line](https://nodejs.org/en/about/previous-releases) · [Vite guide](https://vite.dev/guide/) · [Nest migration guide](https://docs.nestjs.com/migration-guide) | Node 24 is LTS. Vite documents 20.19+ or 22.12+; Nest 12 distinguishes runtime support from newer generator requirements including 24.15+ on Node 24. Choose a patched 24.x meeting the stricter tooling floor, not an arbitrary “latest”. Nest documents ESM and Vitest guidance. |
| [Prisma 7 system requirements](https://www.prisma.io/docs/orm/v7/reference/system-requirements) · [Prisma 7 upgrade guide](https://www.prisma.io/docs/orm/more/upgrade-guides/upgrading-versions/upgrading-to-prisma-7) | Prisma lists Node ^24.0.0 and TypeScript 5.4+ among supported choices. ESM and driver adapter setup are explicit; verify generated-client paths, pool limits and transaction behavior. |
| [PostgreSQL locking](https://www.postgresql.org/docs/current/explicit-locking.html) · [Prisma database support](https://www.prisma.io/docs/orm/supported-databases) | PostgreSQL supports row-level locking; pin and test the specific PostgreSQL 17 image and driver combination, including raw lock queries and deferred checks. No claim of a tested migration. |
| [Tailwind Vite setup](https://tailwindcss.com/docs/installation/using-vite) · [TanStack Query React setup](https://tanstack.com/query/latest/docs/framework/react/installation) | Tailwind documents its Vite plugin. Query requires React 18+, compatible in principle with the React 19 target. Verify exact peer resolution and browser matrix. |
| [Tiptap React](https://tiptap.dev/docs/editor/getting-started/install/react) · [Collaboration](https://tiptap.dev/docs/editor/extensions/functionality/collaboration) · [CollaborationCaret](https://tiptap.dev/docs/editor/extensions/functionality/collaboration-caret) | React bindings use the ProseMirror package and StarterKit. Disable duplicate UndoRedo; carets expect a Yjs network provider. Prove the custom provider exposes compatible awareness and origin handling. |
| [Yjs document updates](https://docs.yjs.dev/api/document-updates) · [relative positions](https://docs.yjs.dev/api/relative-positions) | Updates are commutative, associative and idempotent; state vectors support diffs. Relative positions track edits. Neither guarantees durable delivery, privilege enforcement or meaningful anchors after replacement. |
| [Yjs offline](https://docs.yjs.dev/getting-started/allowing-offline-editing) · [MDN storage and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) · [service workers](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API) | IndexedDB can persist changes, but quota failure and eviction are real. Service workers need a secure context; offline reload needs a cached shell, not just data. |
| [Nest WebSocket adapters](https://docs.nestjs.com/websockets/adapter) · [Redis Pub/Sub](https://redis.io/docs/latest/develop/pubsub/) | Nest's ws adapter supports a custom parser; prove binary framing and outbound delivery explicitly. Redis Pub/Sub is at-most-once, not a durable edit log. |
| [Vitest guide](https://vitest.dev/guide/) · [Playwright requirements](https://playwright.dev/docs/intro) | Vitest documents Vite ≥6.4 and Node ≥22.12; Playwright lists current 24.x and specific supported OS versions. Verify the local Windows edition and CI browser image before adopting the exact releases. |
| [OWASP password storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) | Argon2id baseline is 19 MiB, two iterations, parallelism one. Benchmark against demo memory, do not weaken the minimum for a host. |

### Proof gates

P1: resolve and lock versions only after approval; test ESM, Nest injection, strict type checking, web build and browser launch. P2: validate Prisma generation and real PostgreSQL migrations. P5: require two-client caret, local undo, binary limits, malicious updates and crash recovery evidence before committing to the provider. P6: verify worker upgrades, IndexedDB atomicity and multi-tab recovery. P10: recheck zero-cost terms and hosting constraints rather than relying on this dated review.
