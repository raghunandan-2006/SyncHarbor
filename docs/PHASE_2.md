# SyncHarbor · Phase 2 review report

**19 December 2026 · D:\SyncHarbor · local synthetic demonstration**

P2 implementation was explicitly authorized. This is a review checkpoint. Human P1 visual acceptance remains open. No P3 work has started. No Git metadata was present, so this report uses the inspected file baseline.

## 1. What changed

A local user can register, sign in, change their profile and preferences, manage active sessions, replace their password and sign out. The Nest service authorizes each request against PostgreSQL. The existing workspace stays public, read-only and synthetic. [Local demonstration](../README.md#synthetic-account-demonstration) and [original baseline](PHASE_1.md) are separate.

## 2. Acceptance matrix

| Requirement | Observable result | Review status |
| --- | --- | --- |
| F01 | One account on concurrent normalized registration, generic login errors, new cookie on login and rejected logout replay | Passed locally |
| F02 | Display name and theme persist. Current-password check, replacement session, other-session revocation, active sessions and device theme work | Passed for P2. Document storage controls remain P6. |
| N02 | Invalid origin, forged CSRF, unowned session, stale cookie and throttling checks, no hashes in account responses, secret-pattern scan | Local evidence passed. Real TLS deployment and a comprehensive compromised-password corpus remain outside this proof. |
| N12 | Correlation IDs and allowlisted security events, transactional successful account actions, denied runtime event reads and deletes | Identity portion verified. Workspace audit requirements start with later commands. |
| F24, F25, N06 | Original preview, new account forms, light and dark, keyboard focus, password visibility, errors and automated accessibility | Automated checks passed. Human acceptance and assistive technology remain open. |
| N07 | Form controls and page width checked at 320, 768 and 1440 CSS px with normal and 200% root text, plus P1 width matrix | Passed on all three engines. Browser-menu zoom and physical devices unverified. |
| N15 | Formatting, lint, type checking, builds, actual database, unit, browser, secrets and audit | Local checks passed. Hosted workflow has not run. |

## 3. Database and migration evidence

[Database design](DATABASE_DESIGN.md) details keys, UTC storage, indexes and deletion. The existing PostgreSQL 17.12 development and test databases had zero public tables and neither new role at entry. The two migration directories contain transactional SQL and reviewed column grants. Version 202612190001 adds Account, Profile and Credential. Version 202612190002 adds Session and SecurityEvent. Prisma 7.10.1 generated its ESM client and deployed both versions to both databases. A second setup run confirmed both migrations in each ledger. No schema push, reset or volume replacement.

The test wrapper creates only a randomly named database on port 55474, deploys version one, inserts a synthetic account, upgrades, redeploys and checks the seed and migration ledger. Integration and browser tests run inside independent disposable targets. The wrapper drops its own target on exit. A read-only final check found no disposable databases and no persistent accounts in either cluster. Both existing databases returned readiness 200 and unauthenticated /me 401 using compiled API instances on temporary loopback ports.

| Operation | Actual result |
| --- | --- |
| Read own session, register, write profile and password, insert security event | Allowed as syncharbor_runtime. Security event independently confirmed as the test owner. |
| CREATE TABLE, CREATE TEMP TABLE, ALTER TABLE, CREATE ROLE, SET ROLE syncharbor_migrate | All denied with PostgreSQL 42501 |
| Read migration ledger, read or delete events, change Account.enabled | All denied with 42501 |
| Duplicate email, noncanonical email, missing profile parent | 23505, 23514 and 23503 respectively. Failed transaction left no inserted account. |
| Concurrent same-email HTTP commands | Exactly one 201 and one 409. One stored account. |

Dev and test each have independent bootstrap, migration and runtime passwords. Setup leaves the original .env intact. The launcher passes only the selected runtime database credential to the API. The migration login owns application tables. The runtime login has no administrative membership or schema creation. A trusted local operator can read the ignored files. This separation limits database privileges and does not isolate a compromised host.

## 4. Authentication architecture

[Security design](SECURITY.md) records the threat model, costs and limits. A ten-minute HttpOnly challenge plus a session-bound proof and exact Origin cover registration and login. The server normalizes email, validates explicit fields, reserves a rate budget and runs asynchronous Argon2id outside the transaction. Each hash uses a fresh 16-byte salt, 64 MiB, three passes, one lane and a 32-byte tag. At most two jobs run at once. Unknown accounts receive equal-cost password work.

After verification an account lock and credential revision guard session creation. The browser receives a fresh 256-bit random session cookie only after commit. The stored row contains digests. GET /me returns a session-specific CSRF value for unsafe requests. Revocation, password rotation and profile mutation repeat authorization inside a transaction. Password replacement checks the current password inline and replaces every prior session. Thirty-minute command inactivity and 12-hour absolute limits apply independently. Passive checks do not keep a session alive.

## 5. Authorization and client isolation

[Authorization](AUTHORIZATION.md) separates caller identification from permission to act. The guard checks enabled status and live session. Session listing and revocation filter by the authenticated account. The policy foundation denies absent, inactive, archived or mismatched grants and tests Owner, Administrator, Editor and Viewer ceilings. No workspace resource, membership workflow or role-bearing client contract was added.

The account page waits for /me. It clears private state on invalidation, keys session queries by account and session, cancels obsolete query reads and uses credential-free tab notices. A stale-tab session ID cannot select another identity. Account checks run on focus and at 15-second intervals. Expired or revoked sessions must sign in again. A delayed or missing network response never grants access. The local theme is the only browser preference persisted. No offline authentication, saved documents, service worker or IndexedDB work.

## 6. API inventory

All paths below follow /api/v1. [Exact request and response schemas, errors, status codes and authentication rules](API_DESIGN.md) share [TypeScript contracts](../packages/contracts/index.ts).

| Access | Endpoints and success |
| --- | --- |
| Public GET | /health/live 200, /health/ready 200 or 503, /auth/csrf 200 |
| Pre-auth challenge and Origin | POST /auth/register 201, POST /auth/login 204 |
| Authenticated GET | /me 200 with ETag, /me/sessions 200 |
| Authenticated command with Origin and CSRF | PATCH /me with If-Match, POST /me/password, DELETE /me/sessions/{id}, POST /auth/logout, all 204 |

## 7. Screenshots and accessibility

Open [the local gallery](../.review/phase-2/index.html) in this workspace. Its 14 Chromium PNGs cover registration, login, profile and device settings, two active sessions, validation, checking, denial, network failure and expired access. Password inputs were checked empty before capture. Synthetic account addresses are masked. The gallery and images are intentionally ignored.

| Desktop | Narrow |
| --- | --- |
| [Register](../.review/phase-2/register-light.png) · [Login light](../.review/phase-2/login-light.png) · [Login dark](../.review/phase-2/login-dark.png) | [Register dark](../.review/phase-2/register-dark-mobile.png) · [Login dark](../.review/phase-2/login-dark-mobile.png) |
| [Account light](../.review/phase-2/account-light.png) · [Account dark](../.review/phase-2/account-dark.png) · [Sessions](../.review/phase-2/sessions.png) | [Account dark](../.review/phase-2/account-dark-mobile.png) |

**Automated** checks use axe WCAG A/AA tags through 2.2 AA, both themes, label-based control targeting, heading and alert focus, keyboard submit, reveal and conceal, responsive reflow, and real login recovery. Zero axe violations were reported in the tested states. Delay and abort are intercepted, as is a denied UI state. Registration, login, password change, real 403 confirmation failure, expiry, revocation and switching all exercise the API. The disposable owner ages real session rows for expiry tests.

**Visual review** included inspection of rendered registration, mobile sign-in, account and session captures. Human visual approval, screen-reader use, browser-menu zoom, physical touch testing and WCAG certification have not occurred.

## 8. Distinct regression counts

| Layer | P1 retained | New P2 | Total distinct |
| --- | ---: | ---: | ---: |
| Vitest unit | 3 | 2 | 5 |
| Vitest integration | 7 | 16 | 23 |
| Playwright browser | 9 | 6 | 15 |
| All cases | 19 | 24 | 43 |

The 43 test declarations include one dedicated timing case, leaving 42 non-benchmark cases. The 15 browser scenarios ran three times by design, once per engine. Retries were disabled. Extra diagnostic runs, migration checks, smoke probes and screenshots add no cases. The original seven HTTP scenarios and three configuration scenarios use runtime credentials under their original assertions. The original browser spec is unchanged.

## 9. Commands and environment

Windows x64, workspace Node 24.24.0, npm 11.21.3, existing lockfile, Prisma and adapter 7.10.1, PostgreSQL 17.12, Playwright 1.66.1. The P1 machine is documented in [the baseline](PHASE_1.md). Use [PowerShell setup](../README.md#local-use). Commands below use npm shorthand for `node $syncNpm`.

| Command | Observed result |
| --- | --- |
| git status --short --branch | No Git repository. No init, commit or push. |
| docker compose --env-file .env -f infra/compose.yml ps -a | Existing syncharbor-dev-db and syncharbor-test-db healthy before and after, ports 55473 and 55474. No service changes. |
| npm run db:setup and npm run db:verify | Fresh deployment, repeat deployment and isolated seeded upgrade passed. |
| npm run format:check, npm run lint, npm run typecheck | Passed. Prisma client, API, browser, tests and configuration compiled. |
| npm run build | API and production Vite build passed. Lazy identity JS 13.13 kB raw, 5.12 kB gzip. Identity CSS 3.56 kB raw, 1.27 kB gzip. |
| npm test and npm run test:integration | 5/5 and 23/23. Final standalone integration run 16.51 seconds. |
| npm run test:browser -- --reporter=list | 45/45 in 2.0 minutes on the full run. Uses the compiled service and production assets. |
| npm run test:browser -- identity.spec.ts --project=chromium --reporter=list | After extending the reflow assertions, all 6 passed. |
| npm run test:browser -- identity.spec.ts --project=firefox --project=webkit --reporter=list | All 12 passed with the same extended checks. These repeats do not increase coverage counts. |
| npm run secrets and npm audit --audit-level=high | Pattern scan passed. Registry retry with network access reported zero vulnerabilities. |
| node .local/p2-doc-check.mjs | Ignored local helper checked 159 local paths across 19 Markdown files and table widths. No local database credential matched the 45 changed files or five browser assets checked. |

No reinstall, hosted CI, real outbound email, TLS handshake or deployment. The original physical PostgreSQL stop/restart drill is [P1 evidence](PHASE_1.md). It was not repeated against already-running resources. The bad-credential readiness and safe recovery regression remains in the HTTP suite.

## 10. Cross-browser evidence and corrections

Chromium 161.0.8219.4, Firefox 162.0.1 and WebKit 27.2 each passed all 15 scenarios. The new scenarios cover accessible entry, account lifecycle, other-browser revocation, cross-tab sign-out and switching, idle expiry and recovery, and loading, failure and denial.

Initial registration failed with a permission denial because the ORM insert included default account columns. A parameterized email-only insert kept the narrow grant. An invalid synthetic timestamp was corrected to satisfy the 12-hour constraint. Theme transitions caused temporary contrast failures. Identity control colors now switch immediately. Select targeting uses the combobox role. Layout-time heading focus and explicit field focus stabilized WebKit. Sandboxed Firefox crashed before page creation and the first runner stalled during teardown. The exact interrupted disposable database was removed after checking ownership and absence of active connections. The subsequent complete suite ran outside that sandbox using only the project browser cache.

## 11. Local performance

Ten sequential samples per operation after a successful registration and login. Medians average the two central rounded milliseconds. Nearest-rank p95 is the maximum for this small sample. Login includes the pre-auth CSRF round trip and replacing a presented session. Session verification includes parsing /me. A test-only counter counts pg driver calls including transaction control without recording arguments.

| Operation | Standalone median / p95 | Median / p95 during browser workload | Driver calls per sample |
| --- | --- | --- | ---: |
| Argon2id hash | 203.5 / 304 ms | 415 / 500 ms | 0 |
| Login with challenge | 222 / 280 ms | 412 / 591 ms | 9 |
| Session verification | 13 / 15 ms | 22.5 / 30 ms | 4 |

Small independent samples vary. The loaded run overlapped a two-worker browser suite. No password cost reduction was made. These observations are a local baseline without a production latency claim.

## 12. Complete source inventory

Relative to the pre-edit inventory, 14 additions and 31 modifications. No source removals. A = added, M = modified.

```text
A apps/api/prisma/migrations/202612190001_identity/migration.sql
A apps/api/prisma/migrations/202612190002_sessions/migration.sql
A apps/api/prisma/migrations/migration_lock.toml
A apps/api/src/identity.ts
A apps/api/src/password.ts
A apps/api/src/policy.ts
A apps/api/src/security.ts
A apps/web/src/Identity.tsx
A apps/web/src/identity.css
A docs/PHASE_2.md
A scripts/database.mjs
A tests/browser/identity.spec.ts
A tests/integration/identity.test.ts
A tests/unit/policy.test.ts
M .github/workflows/verify.yml
M AGENTS.md
M README.md
M apps/api/prisma.config.ts
M apps/api/prisma/schema.prisma
M apps/api/src/app.ts
M apps/api/src/database.ts
M apps/api/src/main.ts
M apps/web/src/Landing.tsx
M apps/web/src/main.tsx
M apps/web/vite.config.ts
M docs/API_DESIGN.md
M docs/ARCHITECTURE.md
M docs/AUTHORIZATION.md
M docs/DATABASE_DESIGN.md
M docs/DECISIONS.md
M docs/DEVELOPMENT_ROADMAP.md
M docs/FRONTEND_DESIGN.md
M docs/HANDOFF.md
M docs/PROGRESS.md
M docs/REQUIREMENTS.md
M docs/SECURITY.md
M docs/TECHNICAL_LEARNING.md
M docs/TESTING_STRATEGY.md
M package.json
M packages/contracts/index.ts
M playwright.config.ts
M scripts/secrets.mjs
M scripts/serve.mjs
M tests/integration/http.test.ts
M tests/unit/config.test.ts
```

Ignored local outputs include new .env.runtime and .env.migrate, .local/p2-baseline.txt, .local/p2-doc-check.mjs, .local/p2-*.log diagnostics, synthetic migration staging copies under .local/syncharbor_check_*, regenerated Prisma sources and dist builds, browser test results, refreshed P1 images and .review/phase-2 with its gallery and captures. The original .env, lockfile and Compose volumes were preserved. Keep all credentials outside version control.

## 13. Learning material

[Technical learning](TECHNICAL_LEARNING.md) follows the implementation from the React form through the guard and transaction. It includes beginner explanations, trade-offs and interview questions. [Decisions D16–D19](DECISIONS.md) cover new choices, alternatives and evidence.

## 14. Remaining limits and recovery

No verified email ownership, recovery tokens, mail service or approved comprehensive breach list. The offline pattern filter is limited. Registration conflicts can disclose availability. Source budgets are shared behind the loopback proxy and reset on restart. The local operator can access all project secrets. Secure cookie and HSTS headers were verified under HTTPS configuration over a loopback test harness only. No real TLS host exists. No retention job removes old sessions or events. Remote revocation invalidates subsequent server checks, while a disconnected browser can keep previously displayed information. Sign-out needs online confirmation.

Keep credential files paired with their respective volumes. For an interrupted migration stop application writes, inspect the exact target and Prisma history, preserve a backup and review a corrective forward migration. Do not edit applied SQL, reset, push a schema or drop persistent databases. No backup restoration or destructive rollback drill was authorized.

## 15. Demonstration

Follow [local use](../README.md#local-use). In the configured PowerShell shell inspect the named Compose project, start existing services if stopped, run `node $syncNpm run db:setup`, then `node $syncNpm run dev`. Existing 4317 and 4318 listeners were left untouched. Stop only a recognized previous SyncHarbor launcher with Ctrl+C before using those ports. Use [registration](http://127.0.0.1:4317/#/register) and a private synthetic passphrase. No demonstration credentials are seeded. The [two-browser walkthrough](../README.md#synthetic-account-demonstration) covers revocation and password change. Stop the launcher with Ctrl+C and use `node $syncNpm run db:stop` only when no other SyncHarbor work needs those databases.

## 16. Suggested commit message

`feat: add PostgreSQL-backed accounts, secure sessions and account settings`

## 17. Next gate

Review the P1 and P2 screens, accessibility gaps, deployment limits and security evidence. Resolve any findings, obtain explicit P3 approval and carry the cumulative suite forward. Before P3 implementation review the scoped membership reader, owner invariants, invite races, target-specific action rules and atomic audit requirements in the unchanged [roadmap](DEVELOPMENT_ROADMAP.md). No P3 implementation is authorized.

## 18. Expenditure

Zero financial expenditure. No new package installation, external service, account provisioning, publishing or purchase.
