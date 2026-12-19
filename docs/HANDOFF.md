# SyncHarbor handoff · Phase 2 review gate

**Workspace** `D:\SyncHarbor` exclusively. The user explicitly approved P2 implementation. P1 visual acceptance and P2 review remain open. Only review, verification and corrections are authorized. No P3 work, external accounts, publication, commits or pushes.

Read [Phase 2 evidence and inventory](PHASE_2.md), [progress](PROGRESS.md), [working rules](../AGENTS.md), [local commands](../README.md), [decisions](DECISIONS.md) and the [roadmap](DEVELOPMENT_ROADMAP.md). A local P2 baseline file inventory is in .local/p2-baseline.txt. Keep the original lockfile. Use the documented workspace Node 24.24.0, npm 11.21.3 and local browser cache. Inspect hidden files and current changes before writing.

**Git readiness · 20 December 2026.** Git 2.56.1.windows.2 initialized the local repository at `D:\SyncHarbor` on `main`. At this checkpoint there are no commits, staged files or remotes. The earlier reports describe the pre-Git workspace. The staging dry run and file inventory cover 74 files totaling 590389 bytes, including the root lockfile, placeholder-only .env.example, Prisma schema, both SQL migrations and migration lock. The local path and byte inventory is `.review/git-inventory-20261220.csv`. It is ignored and represents this checkpoint only.

The project scan and a separate scan of all candidates found no confirmed secrets. No candidate contained any of the six local database credential values. Keep all three private environment files, runtime and browser caches, generated code, builds, review images and test output out of Git. Recheck `git status --short --branch`, `git add --dry-run --all -- .` and the secret scan before staging any later changes. No commit or publication is authorized. Human visual acceptance remains pending and Phase 3 requires explicit approval.

**Checkpoint on 19 December 2026.** Both existing Compose services were healthy before and after work, listening on loopback 55473 and 55474. The existing listeners on 4317 and 4318 were left alone. Restart the known SyncHarbor launcher before demonstrating the new API. Test ports 4417 and 4418 were free at exit. Both databases have migrations 202612190001_identity and 202612190002_sessions, independent runtime and migration credentials, zero persistent accounts and no disposable check databases remaining. Keep .env, .env.runtime, .env.migrate and both volumes together. Never recreate or reset them. Check only the named Compose project and intended ports on resumption.

Open `D:\SyncHarbor\.review\phase-2\index.html` for the 14 identity screenshots and `D:\SyncHarbor\.review\index.html` for the [original preview](PHASE_1.md). Exercise registration through the UI with private synthetic credentials. The browser tests require real PostgreSQL and the npm wrappers. The public workspace is still synthetic. No tenant tables, email, sockets, document persistence or offline authentication exist. Before any P3 implementation obtain explicit approval and review outstanding risks in the P2 report.

## Phase 0 design archive

## Review decisions

| Proposed baseline | Why it matters |
| --- | --- |
| 27 core capabilities, one conditional attachment gate | Keep the collaboration path complete without depending on uncertain private file storage. |
| One NestJS process, REST and native WebSockets, PostgreSQL | One enforcement and commit boundary. No microservices, Redis or queue by default. |
| Workspace-wide roles and bearer invitations | No hidden document ACLs. A forwarded invite can be used by another authenticated person before expiry. |
| Opt-in trusted-device copies, seven-day local eligibility | A disconnected device cannot learn of revocation immediately. Confirmed removal purges the ended grant, potentially sacrificing pending edits. Expired login alone locks them. |
| Server receipts, independent local-save indicators and generation-fenced restore | Protect both durability claims and deliberate team decisions. Do not silently overwrite restored content. |
| Zero-cost synthetic demonstration | Local fallback if hosting cannot support durable state, secure cookies, long-lived sockets and hard budget controls. No commercial readiness claim. |

Read [working rules](../AGENTS.md), [project overview](../README.md), [requirements](REQUIREMENTS.md), [decisions](DECISIONS.md) and [roadmap](DEVELOPMENT_ROADMAP.md). [Progress](PROGRESS.md) separates actual evidence from planned outcomes.

## Original P1 checklist · historical

1. Reinspect this workspace and preserve any intervening changes. Check local OS, runtime support, installation needs and isolation before choosing tools or ports. Do not inspect or repurpose StockFlow.
2. Confirm patch and peer compatibility for the ESM baseline. Identify consequential installations and request approval before performing them. Use only project-specific configuration and synthetic fixtures.
3. Deliver the P1 vertical slice: strict web/API boundaries, test harness and builds, original landing and responsive shell, system/light/dark modes, accessible navigation and representative status states. Label fixtures as previews, not working authentication or synchronization.
4. Record actual checks and limitations. P1 exit requires F24, F25, N06, N07 and N15 evidence applicable to that slice. Do not start with cloud accounts, uploads or a paid editor service.

## Highest-risk assumptions to retire

- **P1–P2:** ESM tooling, browser support, Nest metadata and actual Prisma driver/migration compatibility.
- **P5:** binary provider and awareness integration, causal dependency detection, server-side validation, safe checkpoint pruning, room authorization races and lock contention.
- **P6–P7:** offline upgrades, storage limits, multi-tab cleanup, old-grant rejection and restoration during disconnected editing.
- **P8–P10:** stale projections, bounded audit retention, accessible board interaction, real free-tier limits, restore evidence and whether attachments must remain deferred.

The Phase 2 checkpoint above supersedes the setup assumptions in this archive.
