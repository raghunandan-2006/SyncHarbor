# SyncHarbor

**An offline-first collaborative workspace for small teams.** A team can plan a release, co-edit a brief, lose connectivity, and return to a shared document without guessing where its changes were saved.

**Phase 5B · local review gate.** [Temporary network collaboration](docs/PHASE_5B.md) extends the [rich-text editor and CRDT foundation](docs/PHASE_5A.md), [document organization and recovery](docs/PHASE_4.md), [workspace access](docs/PHASE_3.md) and [identity and account safety](docs/PHASE_2.md). Authorized editors share body changes in a temporary server room. Room eviction or server restart can erase content. The [Phase 1 preview](docs/PHASE_1.md) displays synthetic, read-only documents and tasks. Human visual and assistive-technology acceptance is pending. Phase 5C requires explicit approval.

## Local use

Run from `D:\SyncHarbor` in PowerShell with Docker Desktop running. This workspace has a project-local Node 24.24.0 and browser cache. Use this setup once per shell.

```powershell
Set-Location D:\SyncHarbor
$env:Path = "$PWD\.local\node_modules\node-win-x64\bin;$env:Path"
$env:PLAYWRIGHT_BROWSERS_PATH = "$PWD\.local\browsers"
$env:npm_config_cache = "$PWD\.local\cache"
$syncNpm = 'C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js'
node --version
node $syncNpm --version
```

Check that 4317 and 4318 are free and that 55473 and 55474 are free or belong to the two SyncHarbor containers. This workspace already has credentials, dependencies and volumes. The Phase 5B review uses disposable test databases. The existing persistent databases require the additive fourth migration before the development UI can demonstrate the document workspace and editor. After authorizing that local schema deployment, start the existing resources and run the development server.

```powershell
docker compose --env-file .env -f infra/compose.yml ps -a
docker compose --env-file .env -f infra/compose.yml start --wait
node $syncNpm run db:setup
node $syncNpm run dev
```

Open [My workspaces](http://127.0.0.1:4317/#/workspaces), [Home preview](http://127.0.0.1:4317/#/home) or the [landing page](http://127.0.0.1:4317/#/about). Use Ctrl+K in the preview for sample search and the profile menu for theme. Vite refreshes web edits. Restart the command after API edits. For production build review, stop development with Ctrl+C, then run the following.

```powershell
node $syncNpm run build
node $syncNpm start
```

Press Ctrl+C to stop the web and API process pair. Stop just the SyncHarbor databases with `node $syncNpm run db:stop`. Keep the .env paired with its volumes.

### Synthetic account demonstration

Use a fresh browser profile on a trusted machine. If 4317 or 4318 is already occupied, use Ctrl+C in your own existing SyncHarbor launcher before starting the updated version. Leave unidentified listeners alone. The original .env stays paired with its volumes. The first setup creates ignored .env.runtime and .env.migrate files. Keep all three private and backed up together. Setup can run again without replacing passwords or resetting data.

1. Open [Create account](http://127.0.0.1:4317/#/register). Choose a synthetic display name, a unique address at example.invalid and a private, unique 15–128 character passphrase. No verification, delivery or email recovery is available.
2. [Sign in](http://127.0.0.1:4317/#/login) separately. In [Account settings](http://127.0.0.1:4317/#/account), save a name and theme, then reload.
3. Sign in again in a separate private browser context. Refresh sessions in the first window, revoke the other session and reload there. Sign in again, change your password privately, then verify the previous session has ended. Sign out. Test data you create here persists in development.
4. Press Ctrl+C in the launcher. If no other SyncHarbor process needs the databases, run `node $syncNpm run db:stop`. Never remove the volumes as a shutdown step.

### Synthetic workspace demonstration

1. Register and sign in with two synthetic accounts in independent browser profiles, using the account demonstration above. Keep their passwords private.
2. In the first profile open My workspaces. Create two spaces, select each and rename one. The creator is Owner.
3. In the first space select an invited role and create a one-use invitation. Copy the link directly to the second trusted browser profile. Sign in there if prompted, continue to the invitation, verify the workspace and role, then explicitly accept. Discard the link after use. Avoid storing it in screenshots, logs or saved documents.
4. Switch spaces in both profiles. Inspect the different role controls, change the second account's role, and remove it. Its next authorized read fails even with its existing session. The UI rechecks on focus and polls while online.
5. Invite the second account again if demonstrating ownership transfer. Confirm the successor and re-enter the current owner's password. The former owner becomes Administrator. The new owner can archive and reopen the space.

Invitations are 24-hour bearer links under the approved design. Share only with the intended person. Email delivery, email-verified recipient binding and offline copies remain deferred.

### Synthetic document demonstration

1. Create or choose an active workspace and select Documents. Create a folder at the root, open it and create a nested folder. Expand its parent in the folder tree and follow the breadcrumbs.
2. Create a document in the nested folder. Open its metadata route, rename it and move it to the root using Actions. Reload the route to confirm the same document identifier.
3. Move the document to Trash, open Trash and restore it. An empty folder can also be archived and restored. A folder with children, including archived children, must retain its hierarchy.
4. In a second synthetic account, accept a Viewer invitation and inspect the document metadata and navigation. The server rejects Viewer mutations and hides Trash.
5. Open an active document as Owner, Administrator or Editor. Wait for Temporary collaboration active. Invite a second independent account as Editor and open the same document in that profile. Type different synthetic text in both profiles, format it and undo one local edit. Invite a third account as Viewer and verify it receives changes in a read-only editor. Change the second account to Viewer or remove it. The socket rechecks access, and the view refreshes. Open another document to verify independent rooms. Reload while a room is retained to see its temporary state again. Metadata continues to persist. See the local Phase 5B gallery at `.review/phase-5b/index.html`.
6. To watch the collaboration demonstration without deploying the persistent migration, start only the existing test service and use the local Node setup above. Run `npm run build` followed by `npm run test:browser -- --project=chromium --grep "three authenticated browser contexts" --headed`. The wrapper provisions and removes its own disposable database. Stop the test service when finished.

### Fresh checkout only

With the Node version from .nvmrc, npm 11.21.3, Docker Compose and unoccupied resources, run these commands at the root. Use `npm` directly on a shell with Node 24 active. Initialization refuses to replace an existing .env. Browser installation needs a local cache path as above on Windows.

```sh
npm ci --strict-peer-deps
npm run db:init
npm run db:up
npm run db:setup
npx playwright install chromium firefox webkit
npm run dev
```

### Local checks

Keep the existing SyncHarbor test database container available. Leave 4417 and 4418 free for Playwright. The test wrappers migrate disposable databases on the test cluster only and can verify Phase 5B before the persistent Phase 4 schema deployment. Use the local npm CLI above by substituting `node $syncNpm` for `npm` on this machine. The build produces the browser assets scanned by the secret check. To exercise only the editor journey after building, run `npm run test:browser -- --project=chromium --grep "temporary rich text"` with the existing test service running.

```sh
npm run format:check
npm run lint
npm run typecheck
npm run build
npm test
npm run db:verify
npm run test:integration
npm run test:browser
npm run secrets
npm audit --audit-level=high
```

## The portfolio demonstration

Two synthetic teammates open a launch brief. One goes offline and revises the checklist, then reloads. The other continues writing online. After reconnecting, both see the merged content and an explicit server confirmation. Repeat with access removed, or a prior version restored: the old device must not overwrite the team's decision. A viewer can follow the session but cannot write, even with a crafted request.

The defining design choice is **offline document editing, not offline administration**. The browser keeps an opt-in working copy and pending edits. PostgreSQL records accepted history and controls access. Offline access cannot be remotely revoked until contact resumes. See the [sync contract](docs/SYNCHRONIZATION.md) for precise limitations.

## Proposed shape

React + TypeScript and Vite, Tailwind design tokens, TanStack Query for relational reads, Tiptap with Yjs for rich text, IndexedDB and a cached application shell. One Node/NestJS application serves REST and a native WebSocket endpoint backed by PostgreSQL via Prisma. No mandatory cache cluster, job broker, proprietary collaboration service or paid host.

## Reading guide

| Question | Source of truth |
| --- | --- |
| What counts as done? | [28 functional requirements and 16 quality targets](docs/REQUIREMENTS.md) · [phase gates](docs/DEVELOPMENT_ROADMAP.md) |
| What will users see? | [Product and interface design](docs/FRONTEND_DESIGN.md) |
| Who owns state and how is it stored? | [Architecture](docs/ARCHITECTURE.md) · [database](docs/DATABASE_DESIGN.md) · [synchronization](docs/SYNCHRONIZATION.md) |
| Who may do what? | [Authorization](docs/AUTHORIZATION.md) · [security](docs/SECURITY.md) · [API](docs/API_DESIGN.md) |
| How will we establish confidence? | [Testing](docs/TESTING_STRATEGY.md) · [deployment and recovery](docs/DEPLOYMENT.md) |
| Why this stack? | [Decisions and official sources](docs/DECISIONS.md) · [learning exercises](docs/TECHNICAL_LEARNING.md) |
| How do we continue safely? | [Working rules](AGENTS.md) · [progress](docs/PROGRESS.md) · [handoff](docs/HANDOFF.md) |

This is an independent project, not an extension of StockFlow. The eventual target is a zero-cost **synthetic** demonstration, not an uptime guarantee or a commercial service.
