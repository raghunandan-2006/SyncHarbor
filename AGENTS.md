# Working on SyncHarbor

Scope: this workspace only. Read [handoff](docs/HANDOFF.md), [progress](docs/PROGRESS.md), the [roadmap](docs/DEVELOPMENT_ROADMAP.md) and the relevant design documents before work. Inspect the folder, including hidden files and existing changes, before writing. Preserve unrelated and user-authored work. If the requested phase has not been approved, stay at its review gate.

## Boundaries

- Phase 5B (temporary network collaboration within F07, F08, F13, F14 and F26) and its minimal `ws` and `@types/ws` dependency installation are explicitly authorized. Stop at the Phase 5B review gate. Human visual acceptance of previous phases remains pending. Phase 5C requires separate explicit approval. No commits, pushes, provisioning or publishing. Follow README.md for local Node 24 and inspect only the SyncHarbor Compose project before starting services. Preserve .env, .env.runtime, .env.migrate and both volumes. Run database tests via the npm wrappers with disposable test databases. Persistent Phase 4 migration deployment remains gated.
- Keep StockFlow completely separate. Never inspect it for configuration, borrow credentials, target its database, bind its occupied ports, stop services or prune shared resources. Use SyncHarbor-only names, paths, networks, volumes, ports, CI and future secrets. Stop on an ambiguous destructive target.
- Obtain approval before consequential installations, cloud provisioning or publishing. A plan is not permission to spend, publish, migrate shared data or manage external accounts. Use synthetic fixtures, not real customer data.
- Do not put secrets, tokens, private content, raw updates or personal data into source, logs, prompts, screenshots or fixtures. Use placeholders in examples.

## Engineering contract for later phases

1. Pick an approved roadmap slice. State requirement IDs, observable outcomes, affected trust boundaries, fallback and regression cases. Keep one deployable backend until measurements justify more.
2. Keep permissions, membership, sessions and lifecycle authoritative on the server. Reuse the same action policy for REST, sockets, subscriptions, history, search and downloads. Never use a hidden button, cached role or room membership as authorization.
3. Keep one source of truth per state class. No second document-body write path. Preserve the order: local commit before claiming local save; authorized database commit before acknowledgement or broadcast. Never replay across identities or document generations.
4. Treat migration safety, keyboard access, focus, narrow layouts, both themes, error states and honest save indicators as acceptance criteria. Do not disable validation or tests to make a change pass.
5. Use the smallest justified dependency set. Record material changes, compatibility evidence, costs and rejected alternatives in [decisions](docs/DECISIONS.md). Do not invent setup commands before tooling exists.
6. Run relevant checks and earlier regression suites. Report actual commands, environment, outcomes and skips. Add a failing regression case for a reproduced defect before fixing where feasible. Never report planned checks as executed.
7. Update the changed contracts, traceability, [progress](docs/PROGRESS.md) and [handoff](docs/HANDOFF.md). Record unresolved risks and the next authorized action. A gate passes on evidence, not elapsed time.
