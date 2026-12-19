# SyncHarbor · Phase 1 verification report

**19 December 2026 · D:\SyncHarbor · local review gate**  
The user approved Phase 0 and requested Phase 1. Implementation and local checks are complete for review. Phase 2 needs explicit approval. No Git metadata existed, so the file inventory compares the inspected workspace with the original 17 Markdown files.

## 1. Delivered slice

A React shell displays original, read-only sample work. A single NestJS service checks PostgreSQL. The header displays the result from this service. Documents, tasks, people and timestamps come from synthetic fixtures. Theme selection, navigation, filtering, sample search and health retry work locally. The landing page explains which capabilities are planned.

## 2. Acceptance and traceability

| ID | Status at P1 | Evidence |
| --- | --- | --- |
| F24 | Passed locally | System changes propagate. Explicit light and dark work. A saved dark override is present while the application module request is held before React startup. Reload, reset, and blocked-storage fallback passed. |
| F25 | Passed locally for the preview | Skip link, sidebar, drawer, modal focus return, keyboard search, arrow tabs, Back, responsive lanes and reachable navigation passed on three engines. |
| N06 | Automated slice passed | Axe returned zero violations for configured WCAG A/AA tags in the tested states. Both themes, visible focus and reduced motion were exercised. Human screen reader review remains open. |
| N07 | Tested layouts passed | Six widths, 200% text size, high-density reflow and Chromium 200% pinch checks below. Browser-menu zoom has a separate evidence gap. |
| N15 | Local gates passed | Clean dependency installation, production builds, lint, strict types, tests, audit and credential-pattern check passed. The hosted workflow has never run. |

## 3. Installed technology

| Layer | Locally verified versions |
| --- | --- |
| Host | Windows NT 10.0.26300 x64, AMD Ryzen 5 5500U, 12 logical processors, 7.33 GiB visible memory |
| Runtime | Project-local Node 24.24.0, npm CLI 11.21.3, TypeScript 5.9.3. System Node 26.15.0 remains separate. |
| Web | React and React DOM 19.3.1, Vite 8.4.4, React plugin 6.3.1, Tailwind and Vite integration 4.3.5, TanStack React Query 5.108.9, Lucide React 1.94.0 |
| API | NestJS common/core/platform-express 12.7.3, Express 5.3.0, Helmet 9.0.0, class-validator 0.15.1, class-transformer 0.5.1, reflect-metadata 0.2.2, RxJS 7.8.2 |
| Data | PostgreSQL 17.12, Prisma CLI/client/adapter-pg 7.10.1, pg 8.23.1, Docker Engine 29.10.1, Compose 5.8.1 |
| Verification | ESLint 10.17.0, @eslint/js 10.0.1, typescript-eslint 8.76.0, Prettier 3.10.3, Vitest 5.1.2, Playwright 1.66.1, @axe-core/playwright 4.14.1 |

Public npm metadata established published versions and peer ranges before installation. Strict peer resolution, npm ls, npm ci and actual builds supplied local compatibility evidence. See [decisions and technical references](DECISIONS.md) and [the lockfile](../package-lock.json) for the exact graph.

## 4. Repository layout

The root owns checks and workspaces. apps/web and apps/api have separate type environments and builds. packages/contracts exports only shared transport types. infra contains Compose. scripts contains startup, credential initialization and source checks. tests contains unit, HTTP integration and browser scenarios. docs preserves planning and verification history.

## 5. Frontend design and behavior

Home combines a custom two-stripe mark, seeded mountain artwork, patterned document covers, recent work and assigned tasks. Light and dark use the [approved palette](FRONTEND_DESIGN.md), a 4 px spacing scale, 8/12 px radii, a 248 px sidebar, 150 ms transitions and overlay shadows. Tailwind utilities and semantic CSS share tokens. The drawer activates below 768 px. A lane selector replaces three columns at 980 px and below.

The shell includes labeled inputs, native selects and dialogs, disclosure menus, tooltips, tabs, toast feedback, skeletons, empty and error views, confirmation and status controls. Hash routes include home, documents, shared, boards, notifications, settings, individual documents and lazy-loaded about. Ctrl/Cmd+K filters sample titles. The read-only status rail is illustrative. Actual online state uses navigator.onLine separately from a cancellable readiness request with a five-second timeout, one retry for request failures, 30-second foreground polling and manual retry.

## 6. Backend

The API binds to 127.0.0.1:4318. A launch handshake precedes the web listener. Environment checks reject invalid modes and missing, malformed or reused database credentials. Nest injects the Prisma service. Shutdown closes the client. GET /api/v1/health/live checks process responsiveness. GET /api/v1/health/ready issues SELECT 1 through the adapter and returns 503 on failure. See [response conventions](API_DESIGN.md).

## 7. Infrastructure and failure evidence

| Environment | Container | Database and role | Loopback port | Network | Volume |
| --- | --- | --- | --- | --- | --- |
| Development | syncharbor-dev-db | syncharbor_dev | 55473 | syncharbor-dev-net | syncharbor-dev-data |
| Test | syncharbor-test-db | syncharbor_test | 55474 | syncharbor-test-net | syncharbor-test-data |

All four intended ports and six Docker names were checked before first use. Image postgres:17-bookworm resolved to sha256:9022147e05b362b1e08f5c765dfffc9c880b322bfa59501c24190c92f6ee77b7. A model-free Prisma client was generated. On resumption Docker Desktop was stopped. Starting the engine and using Compose start --wait recovered the existing resources. No volume replacement occurred.

A separate live drill kept a compiled test API open on an ephemeral loopback port. Readiness returned 200, then `docker compose --env-file .env -f infra/compose.yml stop test` produced live 200 and ready 503. After `docker compose --env-file .env -f infra/compose.yml start --wait test` the same API returned ready 200. Both containers were healthy before final shutdown and exited with code 0. Ports 4317 and 4318 were released.

## 8. Automated verification

**19 distinct automated scenarios passed.** The three browser projects run identical scenarios. Retries were disabled. The outage drill and individual screenshots add no cases to the total.

| Command from the root | Result |
| --- | --- |
| npm ci --strict-peer-deps | Clean installation, 406 packages added. npm warned about Prisma lifecycle script allowlisting. Generation was verified explicitly. |
| npm run format:check, npm run lint, npm run typecheck | Passed. Type checking includes compiled API, web and test/config code. Prettier checks code and configuration. |
| npm run build | Passed Prisma generation, Nest ESM compilation and Vite production build. |
| npm test | 3/3 configuration cases covering invalid values, environment selection and separate fixed targets. |
| npm run test:integration | 7/7 HTTP cases covering compiled startup, DI, liveness, real readiness, invalid database credentials, shutdown, validation, safe errors, CORS, headers, request IDs, logs and JSON limits. |
| npm run test:browser -- --reporter=list | 9/9 scenarios on each engine, 27/27 executions in 54.4 seconds on the final run. Runs compiled API and production web assets against test PostgreSQL. |
| npm run secrets, npm audit --audit-level=high | Passed. Zero reported vulnerabilities after the Effect fix. |

The [PowerShell instructions](../README.md) invoke npm via the Node 24 binary. Earlier failed checks drove fixes for validation parameter lint, browser globals, accessible labels, clearing search on Escape, drawer focus return, retry-panel closure and implicit link tab stops on Windows WebKit. Test corrections use role-based select matching and accept a list of zero-duration CSS transitions. No assertion was bypassed.

## 9. Browser and accessibility evidence

Chromium 161.0.8219.4, Firefox 162.0.1 and WebKit 27.2 ran the same navigation, live service, themes, keyboard, drawer, reflow, failure, storage, high-density and axe checks. The width matrix covered 320, 375, 768, 1024, 1440 and 1920 CSS px on eight routes including a long document title. Home also ran with double root text at 320, 768 and 1440. All engines reached Documents with a 2× device scale and half-width viewports.

Automated axe scans used wcag2a, wcag2aa, wcag21a, wcag21aa and wcag22aa on eight routes in both themes and the mobile drawer. An additional development smoke used Chromium page scale 2, verified visualViewport.scale, checked eight routes at each of 320, 768 and 1440, and tapped the primary document link using CSS coordinates. The initial pointer attempts used the wrong coordinate space. The successful run reached the document filter at every width.

Visual review covered desktop light and dark, the board, narrow layout, tablet and mobile drawer. Keyboard evidence is automated. Full Chromium with a temporary zoom-control extension timed out at launch. Browser-menu zoom, physical touch hardware, human screen reader use and a formal WCAG assessment remain unverified.

## 10. Performance baseline

| Observation | Local result |
| --- | --- |
| Vite production assets, raw / gzip | Entry JS 287.02 / 90.00 kB, CSS 19.41 / 5.69 kB, lazy landing JS 0.93 / 0.48 kB, HTML 0.45 / 0.29 kB. Separate appearance bootstrap 326 bytes raw. |
| Startup from importing the server launcher to both listeners, then first proxied readiness | Preview 1.68 s / 1.94 s. Development 1.71 s / 1.91 s. One sample each, precompiled API and running databases. |
| Warm HTTP p50 / p95 | Live 5.36 / 7.57 ms. Ready 7.71 / 11.65 ms. One warmup then 30 sequential successful loopback reads per endpoint including JSON parsing. |
| Browser first contentful paint | Chromium 236 ms, Firefox 599 ms, WebKit 324 ms. One fresh context per engine in the two-worker final run. |

The baseline uses local hardware, default Docker limits and no simulated network delay. N08/N09 collaboration and load workloads belong to later phases.

## 11. Screenshot review

Open `D:\SyncHarbor\.review\index.html` locally. The ignored gallery contains 18 Chromium PNGs. Key files are home-light.png, home-dark.png, mobile-navigation.png, document.png, board.png, loading.png, error.png, empty.png, focus-light.png, focus-dark.png, status-examples.png and long-320.png. Width captures use home-{width}.png plus long-title coverage. Browser tests refresh captures. Loading and failure use controlled request delay and abort.

## 12. Security and CI

The API uses Helmet, no-store responses, a 16 KiB JSON body cap, whitelist validation, a loopback origin allowlist, generated request IDs and structured logs restricted to event, method, ID and status. The preview has a restrictive CSP. Secrets remain in the ignored local .env. The scanner checks candidate source and built web assets for common credential patterns. Its coverage is heuristic. The workflow pins actions by commit, disables checkout credential persistence, grants contents read and uses a 20-minute timeout. No hosted execution occurred.

## 13. Complete source change inventory

The original inventory and inspection after interruption establish the comparison. There are 42 additions and 14 updates. All paths are relative to D:\SyncHarbor.

| Area | Added files |
| --- | --- |
| Root | .env.example, .gitignore, .npmrc, .nvmrc, .prettierignore, eslint.config.mjs, package.json, package-lock.json, playwright.config.ts, tsconfig.json, tsconfig.tests.json |
| API | apps/api/package.json, apps/api/tsconfig.json, apps/api/prisma.config.ts, apps/api/prisma/schema.prisma, apps/api/src/app.ts, apps/api/src/database.ts, apps/api/src/main.ts |
| Web | apps/web/index.html, apps/web/package.json, apps/web/public/appearance.js, apps/web/tsconfig.json, apps/web/vite.config.ts, apps/web/src/fixtures.ts, apps/web/src/health.tsx, apps/web/src/Landing.tsx, apps/web/src/Landscape.tsx, apps/web/src/main.tsx, apps/web/src/pages.tsx, apps/web/src/style.css, apps/web/src/ui.tsx |
| Shared | packages/contracts/index.ts, packages/contracts/package.json |
| Automation and infrastructure | .github/workflows/verify.yml, infra/compose.yml, scripts/init.mjs, scripts/secrets.mjs, scripts/serve.mjs |
| Verification | tests/browser/shell.spec.ts, tests/integration/http.test.ts, tests/unit/config.test.ts, docs/PHASE_1.md |

Updated files are AGENTS.md, README.md, docs/API_DESIGN.md, docs/ARCHITECTURE.md, docs/DATABASE_DESIGN.md, docs/DECISIONS.md, docs/DEVELOPMENT_ROADMAP.md, docs/FRONTEND_DESIGN.md, docs/HANDOFF.md, docs/PROGRESS.md, docs/REQUIREMENTS.md, docs/SECURITY.md, docs/TECHNICAL_LEARNING.md and docs/TESTING_STRATEGY.md. The three remaining original designs are preserved. Local generated artifacts include .env, .local runtime, caches and measurement helpers, node_modules, both dist directories, generated Prisma sources, test-results and .review. Keep these outside version control.

## 14. Technical concepts

The [learning guide](TECHNICAL_LEARNING.md) maps concepts to code, engineering trade-offs and interview prompts. It covers package resolution, ESM, strict typing, injection, input and trust boundaries, PostgreSQL pools and isolation, health semantics, UI composition, accessibility, cancellation, tests, CI and measurement.

## 15. Limits and recovery

This is a local synthetic demonstration with one sample workspace. Account state, permissions, real documents, synchronization, offline copies, business models, migrations and deployment remain future work. The image tag can change. Keep .env and the existing volumes together. For a local failure, stop the app and the two named services, inspect the exact project resources and restart them with the existing credentials. Rebuild from the lockfile if dependencies drift. There is no business migration to undo.

## 16. Local start and stop

Use the [exact PowerShell commands](../README.md#local-use) from the project root. After selecting the local runtime, run `docker compose --env-file .env -f infra/compose.yml start --wait` and `node $syncNpm run dev`. For the production preview run `node $syncNpm run build` then `node $syncNpm start`. Press Ctrl+C and run `node $syncNpm run db:stop`.

## 17. Suggested commit

`feat: establish SyncHarbor workspace, health API and accessible preview shell`

## 18. Phase 2 prerequisites

Obtain explicit approval after review. Recheck isolation, review the first migration and separate runtime and migration privileges. Establish fresh and upgrade migration tests, the session and CSRF threat model and a costed password hashing benchmark before implementing F01 and F02. Carry the P1 regression suite forward.

## 19. Expenditure

Zero financial expenditure. All execution was local. No cloud resources, remote repository, commits, pushes, paid services or deployment were created.
