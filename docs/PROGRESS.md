# Progress ledger

## 2026-12-21 · Phase 3 implementation and review

The user authorized F03, F04 and F05 on the clean baseline `d439f7d`. Live origin/main matched that revision. The original GitHub Actions result could not be inspected through available tools. The existing SyncHarbor Compose resources were started after verifying their assigned ports. Real workspace management, tenant-scoped roles, secure bearer invitations, membership lifecycle, ownership transfer, archive/reopen and transactional workspace events are implemented.

[Phase 3 evidence](PHASE_3.md) records actual gate checks and local performance samples, including the fresh and seeded migration verification. All 6 unit, 36 integration and 17 distinct browser scenarios passed (51 complete-suite browser executions, plus nine affected-scenario reruns). The 43 previous distinct cases remain. The corrected workspace fence denies foreign resources even during contention. The original auth and preview routes remain available. The browser test wrapper now isolates each engine's disposable database and API lifetime to respect the unchanged registration throttle. The versioned setup deployed all three migrations on the existing development and test databases. The Phase 3 gate remains open pending visual, assistive-technology and hosted CI review. See [handoff](HANDOFF.md). No commit, push, dependency purchase or infrastructure expenditure occurred.

## 2026-12-20 · Local Git readiness

The user authorized local initialization and review only. Git now recognizes the workspace on `main` under the normal Windows account. The original sandbox-owned empty initialization was moved to the ignored `.local/empty-git-init-20261220` directory. No global Git settings changed. The index is empty with no commits or remotes.

Expanded [.gitignore](../.gitignore) and preserved LF checkouts with [.gitattributes](../.gitattributes). The staging dry run covers 74 files. The project secret scan and comparison against all six local database credentials passed. Three pattern matches were reviewed as two form field identifiers and a documented container image digest. See the [handoff](HANDOFF.md) for the inventory. No application or database changes, new phase, publication or expenditure. The human review gate remains open.

## 2026-12-19 · Phase 2 review

The user explicitly authorized P2 while leaving P1 visual review open. [Phase 2 evidence](PHASE_2.md) supersedes the historical next-step statements below. F01 and the P2 portion of F02 are implemented. Two reviewed migrations are deployed locally. Runtime privileges, account transactions, expiry and revocation passed against real PostgreSQL. All 19 P1 scenarios remain. Five unit, 23 integration (including one timing case) and 15 distinct browser scenarios passed. All 45 browser executions passed with zero axe violations in scanned states.

An initially overbroad ORM insert was narrowed after PostgreSQL denied it. The expiry fixture was corrected to satisfy the lifetime check. Theme-transition contrast, WebKit focus timing and accessible select targeting were corrected. The sandboxed Firefox process crashed and teardown stalled. The interrupted disposable database was removed after verifying its exact name, owner and absence of active connections. The complete suite ran successfully with local browser access. No new dependencies, expenditure, publication or Git revision.

**Next authorized action** is human review and Phase 2 verification or corrections. Keep P3 gated. See [handoff](HANDOFF.md).

## Historical entries

## 2026-12-19 · Phase 1 review

The user approved P0 and explicitly requested P1. The initial 17-file inventory matched the planning baseline. No .git metadata was present. Resumption retained the lockfile, .env, generated client and both existing volumes. Docker Desktop was offline on resumption. Its engine was started and the two stopped SyncHarbor services were restarted by project name.

F24 and F25 are implemented and locally verified for this slice. See the [Phase 1 report](PHASE_1.md) for commands, environment, N06/N07/N15 evidence, limitations and recovery. A clean install and builds passed. Three unit cases, seven HTTP integration cases and nine browser scenarios passed. All three engines passed the same nine scenarios. No hosted run or publication occurred. Both databases stopped cleanly after testing.

Initial failures included a transitive advisory, lint findings, drawer focus restoration, Escape in populated search, accessible labels, WebKit link navigation, a closing Retry panel and brittle test selectors. Final local gates passed after the fixes. Full Chromium with a temporary zoom extension timed out. Chromium pinch zoom and separate reflow checks passed. Assistive technology review remains open.

**Next authorized work** is P1 review and corrections. P2 requires explicit approval. Read [handoff](HANDOFF.md).

## Phase 0 archive · approved

The following records describe the original planning inspection.

## Scope and evidence

| Item | Status |
| --- | --- |
| Initial inspection | The SyncHarbor root was empty, including hidden entries. No existing project files needed merging. |
| Planning baseline | [Requirements](REQUIREMENTS.md), [roadmap](DEVELOPMENT_ROADMAP.md) and [interface plan](FRONTEND_DESIGN.md) define 27 core features, one conditional feature and 16 quality targets. |
| Engineering design | [Architecture](ARCHITECTURE.md), [database](DATABASE_DESIGN.md), [sync](SYNCHRONIZATION.md), [authorization](AUTHORIZATION.md), [security](SECURITY.md) and [API](API_DESIGN.md) describe proposed contracts, not services. |
| Technology review | Public documentation checked; see [decisions](DECISIONS.md). No packages installed, resolved or tested. |
| Verification and release | [Testing strategy](TESTING_STRATEGY.md), [learning goals](TECHNICAL_LEARNING.md) and [deployment](DEPLOYMENT.md) set future gates. No application tests, CI runs, migration, benchmark, recovery drill or deployment performed. |
| Isolation | No StockFlow access or change, no repository initialization, commit, push, credentials, container operations, provisioning or publication. |

## Documentation review

Read-only PowerShell checks on 2026-12-19 matched the exact 17-file inventory, resolved all 79 local link occurrences with matching case, checked table widths and found nine numbered Mermaid blocks (five flowcharts, three sequences and one ER diagram). All F01–F28 entries map once to the same primary gate in both registers. N01–N16 are sequential; the roadmap covers P0–P10. The workspace diagnostics check reported no errors.

Manual review cross-checked grant loss versus session expiry, generation changes, durable acknowledgements, optional attachments and the approval boundary. The proposed palette was also checked by relative luminance. Mermaid structure was checked without rendering; no application, runtime compatibility, browser or accessibility test is implied.

## Later-phase ledger format

For each approved slice record date, phase and IDs; actual changes; revision if one exists; commands and environment; measured results and links; skipped checks and reasons; known risks, rollback and next gate. Keep failures visible until resolved. Use separate statuses for proposed, implemented, verified and released.

The original P0 gate was superseded by the explicit P1 implementation request.
