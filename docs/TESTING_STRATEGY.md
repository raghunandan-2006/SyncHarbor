# Verification strategy

Phase 5B extends the real PostgreSQL integration suite with authenticated WebSocket sessions, independent Yjs replicas, generation and origin denials, isolated candidate validation, state-vector and deletion-set convergence, revocation, retention, reconnect and resource limits. The browser suite exercises independent authenticated writer and viewer contexts on the actual Vite proxy and server. Keep all Phase 5A editor and model cases, including the 100 deterministic schedules. The expected room-retention behavior changes the prior single-tab discard-on-reload assertions, while editor disposal, document isolation and generation isolation still hold. Record distinct cases, browser executions, deterministic schedules, latency samples and pending evidence in [Phase 5B](PHASE_5B.md).

Phase 5A adds deterministic schema/CRDT tests, a PostgreSQL-backed metadata boundary case, and real editor browser scenarios. Model tests compare ProseMirror structure and Yjs snapshots (including deletion sets), exercise 100 seeded schedules with delayed and duplicate delivery and differential repair, and replay one update 1,000 times. These runs are model evidence. P5B–P5D must verify admitted updates, network faults, durable receipts and restart separately. Browser checks cover editor toolbars, undo, content safety, identity/route isolation, temporary indicators and reflow, and capture synthetic screenshots. Local editing timings record body size, samples, median and p95 per engine on the local reference machine. See [Phase 5A evidence](PHASE_5A.md) for actual results.

The P4 regression suite extends the PostgreSQL-backed workspace tests with resource identity, depth, cross-tenant constraints, permission ceilings, archival, recovery, concurrency, rollback and privilege cases. The migration wrapper seeds a Phase 3 workspace and Owner before deploying migration 0004, then repeats deployment. The browser suite adds a persistent route and metadata lifecycle workflow, responsive theme checks and scoped cache/error states. See [Phase 4 evidence](PHASE_4.md) for actual results.

[Phase 3 evidence](PHASE_3.md) adds workspace policy and PostgreSQL integration scenarios, actual browser workspace journeys and a delayed-response cache test. The disposable wrapper exercises both fresh migration deployment and seeded Phase 2 upgrade, then repeats deploy. The workspace suite tests SQL constraints, scoped HTTP errors, grant revisions, invitation races, ownership races, audit rollback, runtime privilege denial and local timing samples with 100 synthetic member rows. Browser tests exercise different signed-in contexts and avoid writing raw invitations to screenshots. Timings and engine executions are accounted for separately from distinct test cases.

[Phase 2 evidence](PHASE_2.md) adds real account HTTP tests and browser scenarios. Use the npm wrappers so migrations and tests run on uniquely named disposable databases. Keep the test cluster separate from development. Denied role operations are actual PostgreSQL statements. Only delay, transport failure and a denied UI response use Playwright interception. Expiry uses the disposable owner to age synthetic rows. Never put passwords in snapshots, test names, console statements or screenshots. Test timings and repeat deployments are reported separately from functional coverage.

[Phase 1 execution evidence](PHASE_1.md) records the current checks. This is the evidence plan for [F01–F28 and N01–N16](REQUIREMENTS.md). Use synthetic workspaces Harbor Lab and Cedar Studio. Give each an owner, administrator, editor and viewer; include one account with different roles across both, a removed member and an outsider. Use deterministic clocks, isolated databases and disposable browser profiles.

## Layers and gates

| Layer | Tool and scope | Evidence required |
| --- | --- | --- |
| Static | Strict TypeScript, lint, import boundaries, schema and production build checks | No errors, browser bundle free of server-only dependencies and secrets |
| Unit and component | Vitest, browser-like component environment where appropriate | Policy table, error mapping, save state, role affordances, theme and keyboard transitions; mock transport only at explicit boundaries |
| Protocol/model | Vitest with real Yjs and the selected editor schema, seeded transport scheduler | Reproducible event trace, final supported content, state and receipt invariants; replay a failing seed unchanged |
| Integration | Nest test harness, real PostgreSQL, real HTTP and WebSocket clients | Migrations, locks, FK constraints, duplicate commands, cookie/CSRF behavior, commit failures and rebuilds. Do not substitute an in-memory SQL dialect. |
| Browser | Playwright independent contexts for users, pages in one context for tabs | Actual offline reload, service worker update, focus, presence, reconnect, stale role and cross-account isolation; no production data |
| Accessibility and design | Automated accessibility checks plus keyboard, screen reader, zoom, contrast, touch and visual review | Review meaningful states in both themes; record browser, viewport and deviations. Screenshots alone cannot establish WCAG conformance. |
| Operational | Bounded synthetic workload, process termination and isolated backup restoration | Raw timings, environment, resource peaks, retry counts, restore checks and documented limitations |

## Regression scenarios by phase

| Gate | Repeatable checks |
| --- | --- |
| P1 · F24–F25 | System preference, reload, keyboard-only navigation, reduced motion, focus after drawer close, long titles, 320/768/1440 px, 200% zoom, light/dark contrast. |
| P2 · F01–F02 | Concurrent registration, generic failed login, throttling, fixation, missing or forged CSRF, origin rejection, password rotation, session ownership, expiry and logout. |
| P3 · F03–F05 | Test every [matrix](AUTHORIZATION.md) cell plus direct-ID substitution, expired and double redemption, regrant, concurrent owner transfer and stale administrator action. Repeat against later transports. |
| P4 · F06, F23 | Concurrent tree moves cannot form a cycle. Depth 8 succeeds, 9 fails. Foreign parents, nonempty delete, stale revisions, archive and recovery preserve isolation. |
| P5 · F07–F09, F13–F14, F26 | Independent writers, viewer injection denial, IME and local undo, no duplicate initialization, carets expire, corrupt frames, causal gaps, repeated IDs, crash windows and compaction. |
| P6 · F10–F12 | Force one context offline, edit, close, reopen via cached shell, reconnect, verify peers. Repeat with two tabs, blocked upgrades, long gap, storage denial, quota, no cache, expired login, removal, archive, regrant and another account. |
| P7 · F15–F16 | Rebuild and preview each checkpoint, race write against restore in both orders, lose restore response then retry, retain pre-restore version, reject old-generation queue after restart. |
| P8 · F17–F18, F21–F22 | Anchor through inserts and deletion, detached threads, duplicate mention retries, withdrawn rights before inbox open, stale search projection after restore, redacted activity versus audit. |
| P9 · F19–F20, F27 | Concurrent cross-lane moves, stale order recovery, keyboard and touch parity, invalid assignee, Unicode export, Markdown escaping, safe links, no pending or unauthorized data. |
| P10 · F28 conditional | If enabled, test signature spoofing, decompression limits, quarantine, quota races, object isolation and cleanup. If deferred, assert no route, upload control or public bucket. Run entire prior suite and recovery drill. |

## Collaboration oracle and fault injection

1. Start three replicas from an identical seeded baseline. Generate concurrent insertion, deletion, mark, split and list operations with a seed. Preserve actor and operation IDs. Partition one replica, duplicate and permute deliveries, drop acknowledgements, then restore reliable delivery.
2. Compare all replicas to an independent reconstruction from **accepted** operations only. Compare canonical editor trees including marks, not just plain text, plus state vectors and absence of further semantic changes after bidirectional differential exchange. A vector match alone can miss delete differences. Assert absence of unresolved dependencies and duplicate domain effects. Test known expected text on small hand-authored examples, not only self-consistency.
3. Simulate termination before local commit, after local commit before send, before database commit, after commit before broadcast, after ack before local cleanup and during checkpoint publication. Check exactly which save labels were permitted. Kill the process, not the durable database volume. Separately simulate quota, corruption, database unavailability and incomplete snapshot transfer.
4. Race revocation and archive against join, update, outbound delivery, version read and export. Record the serialization order: no post-denial protected write or newly dispatched private payload. Assert no data crosses identities after sign-out. Do not treat data already sent as revocable.
5. Run at least 100 recorded schedule seeds and the 1,000-delivery duplicate test. A failure records the seed, minimized redacted sequence and snapshot/head identifiers in test artifacts, never real text. Add the regression permanently.

## Measurement protocol

- Reference target: record actual OS, browser build, CPU and memory. Propose a 4-core/8 GiB client, API limited to 2 vCPU/1 GiB, separate PostgreSQL with 1 GiB, 50 ms simulated round-trip latency, warm connections and no packet loss for baseline. Label deviations rather than comparing incomparable runs.
- Seed 10 workspaces with 100 documents each, 50 KiB representative open body, one room with five writers at two small updates/s each and five readers, plus five ordinary metadata reads/s and one search/s. Use one-minute warm-up and three five-minute samples. Measure cold start separately. Include a near-limit state and throttled-network run as stress tests, not baseline replacements.
- Use a shared monotonic harness clock or calibrated timestamps for cross-page timing; measure input to next rendered frame locally and at the peer, and HTTP request to completed response. Report each run's sample size, p50/p95/p99, error count, lock waits, event-loop delay and memory. All baseline runs must meet N08–N09. Do not exclude failures or hide reconnect time.
- For N10–N11 run 30 trials per supported browser: 100 pending updates of at most 1 KiB each, from reachable server with valid session through visible convergence; separately measure offline navigation to editable content with warm shell. Verify N13 after 100 join/leave cycles and 60 seconds of cleanup. Verify N14 against [deployment](DEPLOYMENT.md) using a genuinely isolated database.
- Chromium on each change for critical browser paths; Chromium, Firefox and WebKit at phase exits for supported features. Explicitly record unavailable engines and unsupported platform behavior. No silent skips, retries that mask flakes or reference-image refresh without review.

## Evidence and release discipline

Every phase adds to, never replaces, earlier coverage. On each change run static checks, unit tests, affected integrations and established critical browser paths. At phase exit run the complete accumulated suite, security review, design checks and relevant performance tests. Preserve redacted artifacts within a quota. Track N01–N02 with policy and identity checks, N03–N05 with fault runs, N06–N07 with UI review, N08–N11 with measured workloads, N12–N13 with trace and resource checks, N14–N16 with restore, CI and budget evidence.

Record date, revision, dependency versions, environment, command, result, skips, failure links and remaining risk in [progress](PROGRESS.md). “Not run” is distinct from “passed”. A reproducible regression, unsafe migration, unauthorized success, false save indication or lost confirmed edit blocks release.
