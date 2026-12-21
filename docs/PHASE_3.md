# SyncHarbor · Phase 3 verification report

**21 December 2026 · D:\SyncHarbor · Phase 3 review gate open.**

The user explicitly authorized F03, F04 and F05. Earlier human visual acceptance remains pending. The scope ends at workspace management, invitations and role enforcement. The next phase requires explicit approval.

## 1. Baseline and isolation

The starting tree was clean on main at `d439f7d16d90045afb14189a15d3411205c88e1c`. The configured origin is the user's SyncHarbor repository. Local origin/main pointed to the same commit. An authorized read-only `git ls-remote origin refs/heads/main` confirmed the live remote matched. No Git revision or remote was changed.

GitHub Actions workflow definition was present. The GitHub CLI and a connected GitHub tool were unavailable, so the initial hosted result could not be inspected. The local and hosted evidence are separate.

Docker Desktop's existing engine initially was stopped. After checking the dedicated ports, the two existing SyncHarbor containers were started and reported healthy. The credentials, volumes and other projects were preserved. Database checks use disposable names on the test cluster. No dependencies, external accounts, deployment or paid infrastructure were introduced.

## 2. Acceptance matrix

| Requirement | Implementation | Evidence |
| --- | --- | --- |
| F03 | Create with Owner, personal list, detail, switch, rename, owner-only archive and reopen | Workspace HTTP tests exercise creation, direct-ID isolation, roles, lifecycle and atomic owner constraints. Browser journeys exercise onboarding, switching and settings. |
| F04 | Issue 24-hour one-use bearer invites, preview, accept, revoke, list members, remove and leave | Real PostgreSQL tests cover digest-only storage, expiration, revocation, duplicate active membership, concurrent redemption, issuer authority and rejoin. The browser shares a local fragment link between independent sessions. |
| F05 | Owner, Administrator, Editor and Viewer, live scoped authorization, target restrictions, atomic transfer | Role policy and actual HTTP tests, cross-tenant identifiers, stale role revision, competing transfers, concurrent removal and role changes, and owner constraint checks. |

The [authorization matrix](AUTHORIZATION.md) is the broader product contract. The current implementation covers only workspace operations. N01 and N12 apply to these operations. N06/N07 automated results and N15 regression commands are below. RLS, the full audit-view UI and later document features are future work.

## 3. Schema and database design

| Model | Phase 3 role |
| --- | --- |
| Workspace | UUID, bounded name, revision, creation and archival instant. |
| Membership | Composite (workspaceId, accountId) primary key, enum role, revision, last removal revision, join and removal instants. Unique partial index and deferred triggers require exactly one active Owner. |
| Invitation | UUID, workspace-scoped issuer and redeemer relationships, non-owner role, unique 64-character SHA-256 digest, issuance, expiry, revocation and consumption instants. Database lifetime and consumption checks. |
| WorkspaceEvent | UUID, workspace, actor, kind, optional target, request correlation UUID, creation instant and scoped time index. Insert-only runtime permission. |

The five identity models and the first two migrations remain. The third versioned [migration](../apps/api/prisma/migrations/202612210003_workspaces/migration.sql) adds four models for a total of nine. SQL includes partial unique indexes, deferred triggers and composite invitation foreign keys in addition to the Prisma declarations. Account and workspace deletion is restricted where history refers to them. Removed members retain their row for continuity and attribution. Workspace permanent deletion remains deferred.

The transaction sequence is live session, account lock, workspace row lock scoped by preliminary membership, current membership recheck, target policy, changed rows, required events and commit. Invitation redemption initially resolves an available digest, then locks the corresponding workspace and repeats all invitation checks. Reads also use the workspace fence. Personal lists use a single scoped query. PostgreSQL default Read Committed means statements performed after the workspace lock see the preceding committed membership transition. Exactly one owner remains after transfers. The workspace lock serializes requests within a tenant, while account locks also order requests from the same account across tenants. Database timeouts bound contention. This approach favors simple correctness for the current local workload.

The runtime has targeted DML on workspace tables, and no audit SELECT, UPDATE, DELETE or schema modification grants. Actual read-only privilege probes against both persistent SyncHarbor databases returned current_user syncharbor_runtime, workspace SELECT and WorkspaceEvent.kind INSERT true, schema CREATE, database CREATE/TEMP, event SELECT/DELETE, member DELETE and elevated role flags false. The disposable PostgreSQL test suite also proved denied ALTER, role creation, event UPDATE and other forbidden statements. Application-level tenant isolation uses scoped queries and live authorization. PostgreSQL RLS remains deferred. The runtime database credential could access data from any tenant within its granted tables, so its protection remains important.

## 4. Workspace-specific permission matrix

All actions require a live session. Member actions require a live workspace grant except authenticated create and invitation preview/accept. Archive restricts entry to the Owner's shell and reopen operation.

| Action | Owner | Administrator | Editor | Viewer | Nonmember |
| --- | --- | --- | --- | --- | --- |
| Create workspace, list own accessible spaces | Yes | Yes | Yes | Yes | Yes |
| Read active workspace and member names/roles | Yes | Yes | Yes | Yes | No |
| Rename | Yes | Yes | No | No | No |
| Read, create, revoke editor/viewer invitations | Yes | Yes | No | No | No |
| Read, create, revoke administrator invitations | Yes | No | No | No | No |
| Change or remove editor/viewer roles within actor ceiling | Yes | Yes | No | No | No |
| Appoint, demote or remove administrator | Yes | No | No | No | No |
| Change or remove Owner through ordinary member routes | No | No | No | No | No |
| Transfer ownership to active successor with password | Yes | No | No | No | No |
| Archive, read archived shell, reopen | Yes | No | No | No | No |
| Leave active workspace | After transfer | Yes | Yes | Yes | No |
| Redeem valid invitation for this space | No (already active) | No (already active) | No (already active) | No (already active) | Yes, subject to issuer and invitation state |

Administrator target-role checks apply both before and after a proposed role change. Self-promotion is denied. Scoped identifiers from unrelated workspaces return a generic unavailable response. A completed removal denies subsequent workspace requests even when the removed account's session remains active.

## 5. Invitation and event architecture

A random 32-byte capability is encoded as base64url, hashed with SHA-256 and returned once after successful commit. The link uses a URL fragment, which the browser immediately replaces with the invite route and keeps in page memory. The user explicitly sees the space and invited role before acceptance. Authenticated endpoints verify live session, CSRF, expiration, consumption, revocation, issuer role, workspace lifecycle and duplicate membership under the same database fence. Invitation acceptance updates the invitation and inserts or reactivates the member atomically. The former grant revision cannot be reinstated by a stale mutation.

The approved product design uses bearer invitations. Named recipient binding and email verification were deferred originally. Anyone who receives or is forwarded a still-valid bearer link may redeem it if otherwise eligible, so users must share privately. No email delivery exists. Raw token retrieval after creation is unavailable. A lost creation response is resolved by revoking and reissuing a link.

Workspace creation, rename, invitation issuance/acceptance/revocation, member addition/removal, role change, ownership transfer and archive/reopen all record events in the same transaction. Authorization failures use the existing redacted request diagnostics. No event contains passwords, token digests, raw invite links or private content. The database tests query event metadata with the isolated migration role and prove the runtime is denied audit reads and writes other than insert.

## 6. API and UI

The [API inventory](API_DESIGN.md#implemented-workspace-contract--p3) has all 16 endpoints, methods, schemas, permissions, status codes and transactional behavior. [Shared contracts](../packages/contracts/index.ts) specify the safe response shapes. Workspace setting and target role updates include revision preconditions. The existing session and CSRF system stays in force. General command receipt and cursor pagination conventions are future hardening. The local UI does not auto-retry uncertain commands.

The real dashboard is at `/#/workspaces`, linked from the account page and public preview selector. An authenticated first-time user can create a space. The selector shows role labels and accessible spaces, with owner-only archive shells. Settings, members, invitations and access management show actions permitted by the current role. A native dialog provides confirmations and password reauthentication. Invitation acceptance is at `/#/invite`. Document and task examples remain explicitly synthetic.

The frontend uses account and session IDs for workspace lists, and workspace IDs and grant revisions for sensitive member and invite queries. Switching unmounts the previous detail, cancels pending queries and discards its share link. Inaccessible state is hidden on errors. BroadcastChannel signals cause invalidation or session verification. Online polling at 10 seconds, identity checks at 15 seconds and focus checks detect changes across tabs and contexts. Previously disclosed information may remain on a device until it learns about removal. Offline revocation, cached document deletion and synchronization are later-phase work.

## 7. Verification and recovery log

Environment: Windows 10.0.26300, AMD Ryzen 5 5500U (12 logical CPUs), 7.3 GiB reported RAM, project-local Node 24.24.0, npm 11.21.3, PostgreSQL 17.12 in existing Docker containers, Prisma 7.10.1, Vitest 5.1.2 and installed Playwright Chromium, Firefox and WebKit.

Commands use the README's local Node and npm configuration. Each browser engine now receives its own disposable database and API process so the cumulative registrations do not exhaust the real per-source account throttle. The browser wrapper uses the existing test ports 4417/4418.

Initial workspace integration ran 31 cases successfully including 23 baseline cases. The enlarged integration suite ran 35 cases successfully, including a row-lock contention test, audit failure injection and the local performance workload. Fresh and seeded upgrade migration deployments each repeated successfully with three migrations. Initial browser execution found a theme test selector mismatch after successful local invitation acceptance. The selector was corrected. The subsequent 51-execution run passed 47 and found an existing preview route-focus timing defect and a shared registration budget exhausted in later WebKit tests. The focus effect now runs at layout time and the wrapper isolates each browser engine. The corrected cumulative browser run passed 51 of 51.

During final isolation review, an unauthorized user requesting a locked foreign workspace received a 500 timeout. A PostgreSQL regression probe reproduced the failure (35 passed, one failed). The lock query now filters by preliminary membership before taking the row lock, followed by the live authorization recheck. The final integration suite passed all 36 cases, including the new probe, direct role and tenant substitutions, and two different eligible accounts racing to accept the same link. The frontend immediately removes a 404-denied workspace from its active personal list and invalidates that list. All six affected workspace browser executions passed against the final implementation, and an expanded loading, error, stale-response and cross-tab identity scenario passed in each engine in a separate final run.

| Command or check | Recorded outcome |
| --- | --- |
| `npm run db:verify` | Fresh deployment and seeded Phase 2 upgrade, each with three migrations and repeat deploy. |
| `npm run db:setup` | Applied and verified three migrations in each existing test and development database. Volumes preserved. Subsequent privilege probes verified restrictions in both persistent databases. The scoped disposable database count was zero after verification. |
| `npm run build` | Final API generation/TypeScript and Vite production build passed. |
| `npm run test:integration` | Final 36/36 against PostgreSQL in a disposable database, including original 23. |
| `node node_modules/vitest/vitest.mjs run tests/unit` | Final 6/6, including original five. |
| `node node_modules/typescript/bin/tsc -p apps/web` and `-p tsconfig.tests.json` | Both passed after final build. API compilation passed as part of build. |
| `npm run format:check`, `npm run lint` | Passed. |
| `npm run test:browser` | Corrected full run 17/17 in each Chromium 161.0.8219.4, Firefox 162.0.1 and WebKit 27.2, 51 executions. |
| `npm run test:browser -- tests/browser/workspaces.spec.ts` | Final affected-suite rerun 2/2 in each engine, six executions. New checks include 200% text reflow at 320 and 768 px. |
| `npm run test:browser -- tests/browser/workspaces.spec.ts --grep "stale workspace requests"` | Expanded final cache/identity scenario 1/1 in each engine, three further executions. |
| `npm run secrets`, `git diff --check` | Passed. A separate in-memory comparison of all six local database credential values against 82 candidate files found zero matches. |
| `npm audit --audit-level=high` | Found zero vulnerabilities. |

There are 59 distinct automated cases in the current suites (6 unit, 36 integration including the two timing cases, 17 browser scenarios). All 43 Phase 2 distinct cases were preserved. The corrected 51-execution full browser suite and nine affected-scenario reruns passed. Earlier failed and intermediate runs are excluded from that total. Browser workflows verified keyboard dialog entry and focus restoration, actual role changes, explicit reauthenticated transfer, archive/reopen, membership revocation, invitation acceptance, switching, and account isolation across tabs. Automated axe scans reported zero violations in the tested states in all three engines. Layout checks passed at 320, 768, 1440 and 1920 pixels and the affected 200% text-size checks. These findings do not stand in for human visual or assistive-technology acceptance.

## 8. Local performance baseline

The real API suite created 100 additional synthetic members in a workspace (101 total). Ten warm sequential samples per operation were timed through HTTP on the local machine. Median averages the fifth and sixth sorted values. p95 uses nearest rank (the maximum at n=10). Driver calls include transaction boundaries, session checks, locks and event writes. Switch measures the HTTP detail and member-list sequence from the client, excluding browser paint and interaction.

| Operation | Samples | Median ms | p95 ms | Total pg calls |
| --- | ---: | ---: | ---: | ---: |
| List workspaces | 10 | 22.6 | 32.0 | 70 |
| Create workspace | 10 | 37.4 | 50.4 | 110 |
| List 101 members | 10 | 42.7 | 59.7 | 110 |
| Verify workspace permission | 10 | 29.1 | 38.1 | 80 |
| Accept invitation | 10 | 72.9 | 97.8 | 200 |
| Switch metadata sequence | 10 | 74.3 | 123.4 | 190 |

EXPLAIN (FORMAT JSON) on the representative member query selected a Bitmap Heap Scan with Membership_pkey. The scoped composite key, account/removedAt index and invitation digest/workspace indexes cover the current access patterns. The table reports the final 60 samples; earlier integration runs collected separate samples while code and concurrency tests evolved. These samples characterize local responsiveness, with no production capacity claim.

## 9. Review artifacts

The ignored local screenshot gallery is `.review/phase-3/index.html`. Eleven captures use actual Chromium rendering with synthetic display names: onboarding, owner invitation controls, acceptance, four member layouts from 320 to 1920 pixels across both themes, removal confirmation, revoked view, password confirmation for transfer and archived shell. Invitation and password fields are empty or concealed in the captures. The earlier galleries remain in `.review` and `.review/phase-2`. The README has multi-user local demonstration steps.

## 10. Remaining review items and continuity

Human visual and assistive-technology review, earlier phase visual acceptance, and hosted CI evidence remain pending. General idempotency receipts, pagination, named verified invitations and RLS remain documented limitations. Document body storage, WebSockets, offline storage and collaboration functionality belong to later phases.

Before Phase 4, review the Phase 3 evidence and local gallery and obtain explicit implementation approval. The folder/document slice must use tenant-scoped composite keys and the same live membership policy and workspace fence, verify cycle and depth invariants, introduce document lifecycle and generation fencing, and retain all current role, invitation and isolation regressions. Body persistence belongs to the later synchronization contract.

See [technical learning](TECHNICAL_LEARNING.md) for the concepts and questions, [decisions](DECISIONS.md) for trade-offs, and [handoff](HANDOFF.md) for the current stop.

## 11. Changed-file inventory

| Area | Modified files |
| --- | --- |
| Working rules and local use | AGENTS.md, README.md |
| Prisma and API | apps/api/prisma/schema.prisma, apps/api/src/app.ts, apps/api/src/identity.ts, apps/api/src/policy.ts, apps/api/src/security.ts |
| Web | apps/web/src/Identity.tsx, apps/web/src/main.tsx |
| Shared tooling | packages/contracts/index.ts, scripts/database.mjs |
| Unit regression | tests/unit/policy.test.ts |
| Contracts and evidence | docs/API_DESIGN.md, docs/ARCHITECTURE.md, docs/AUTHORIZATION.md, docs/DATABASE_DESIGN.md, docs/DECISIONS.md, docs/DEVELOPMENT_ROADMAP.md, docs/FRONTEND_DESIGN.md, docs/HANDOFF.md, docs/PHASE_1.md, docs/PROGRESS.md, docs/REQUIREMENTS.md, docs/SECURITY.md, docs/SYNCHRONIZATION.md, docs/TECHNICAL_LEARNING.md, docs/TESTING_STRATEGY.md |

| Area | Added files |
| --- | --- |
| Migration | apps/api/prisma/migrations/202612210003_workspaces/migration.sql |
| Server | apps/api/src/workspaces.ts |
| Web | apps/web/src/Workspaces.tsx, apps/web/src/invitation.ts, apps/web/src/workspaces.css |
| Tests | tests/integration/workspaces.test.ts, tests/browser/workspaces.spec.ts |
| Report | docs/PHASE_3.md |

The local gallery, generated Prisma client, build products, disposable configuration files and browser artifacts are ignored. The Phase 1 report's Markdown hard break was changed to the equivalent backslash form to eliminate trailing whitespace. Git remains on main with 27 unstaged tracked modifications and eight untracked additions. A final live remote ref check matched the unchanged baseline. Both existing SyncHarbor containers were healthy, with no remaining disposable test databases or test-port listeners.

Recommended commit message after review:

`feat: implement workspace membership, secure invitations and role-based access`

Actual additional expenditure: ₹0.
