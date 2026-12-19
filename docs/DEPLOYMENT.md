# Deployment design · zero-cost synthetic demonstration

**No host selected, account created, container started, CI configured or release published.** This is a later-phase plan. Before consequential installs, provisioning or publishing obtain explicit approval. Verify current pricing and limits at decision time, not from a remembered free-tier offer.

## 9. Proposed deployment

```mermaid
flowchart LR
  Dev["Reviewed source"] --> CI["GitHub Actions checks and build"]
  CI --> Gate{"Release approved and zero-cost fit?"}
  Gate -->|Yes| Host["Single HTTPS origin with WSS support"]
  Gate -->|No| Local["Isolated local synthetic demo"]
  Browser["Browser and offline shell"] <-->|HTTPS and WSS| Host
  Host --> App["One Nest process and built web assets"]
  App <-->|Private TLS connection| PG[("Dedicated PostgreSQL")]
  PG --> Backup["Restricted backup or synthetic rebuild plan"]
  App -.-> Metrics["Redacted health and timings"]
  App -.-> Files["Optional private objects after F28 review"]
```

Use a single instance. A platform that silently runs multiple active instances, terminates every WebSocket early, charges automatically on quota exhaustion or lacks persistent PostgreSQL is not an acceptable default. Never put durable edits on ephemeral host disk. A static-only host cannot serve the collaboration backend.

## Isolation and environments

| Environment | Plan | Prohibited coupling |
| --- | --- | --- |
| Local | Dedicated SyncHarbor project namespace, database, non-default verified-free ports, restricted origin and synthetic seed. Compose may provide PostgreSQL and later the app. | No shared credentials, mounts, network, service names, cleanup operations or port takeover from StockFlow. Never stop unrelated services. |
| Integration | Disposable per-run database and browser profile, separate test secrets, least privilege, bounded CI lifetime | No pointing tests at development or hosted data; no global cleanup. Validate exact target before teardown. |
| Demo | One approved origin, one API instance, dedicated private database, scoped secrets, hard resource limits, named synthetic users | No commercial data, production integrations, unrestricted public upload or fallback billing. |

Prefer one built web bundle served alongside the API. Reverse proxy must preserve upgrade headers, TLS and an idle timeout safely beyond heartbeats. Configure trusted proxy hops explicitly. Keep the service worker script revalidatable and versioned assets immutable. Never cache private API responses. A rolling release must not run independent room hosts concurrently: drain, signal reconnect, stop old process, start compatible replacement, rehydrate and verify.

## Hosting qualification

1. Record provider, date, plan, allowed portfolio use, payment method requirements, hard spend cap, compute hours, sleep and cold-start behavior, bandwidth, socket limits, region, data retention, TLS, connection limit, backup/export options, CI minutes and artifact retention. Budget against [reference load](TESTING_STRATEGY.md), including near-limit documents. No chargeable overage or assumed perpetual free allowance.
2. Require a no-cost database with durable transactions, migrations and enough capacity for updates, receipts, versions, logs and indexes. Keep application pool below provider limits with headroom for migrations and recovery. Measure real usage and warn at 80%; stop unsafe growth, not durability controls.
3. Verify host upgrade, cookie, Origin and reconnect behavior from two browser profiles. Document cold-start delay separately. Confirm server-side rate limits, hard demo caps and a reset policy. Limit public registration or use an approved invite-only demo mode while retaining full authentication; never expose shared privileged credentials.
4. If any mandatory requirement fails, use an isolated local demonstration on existing hardware. No paid upgrade, hidden public tunnel, external email, Redis, worker fleet or object store is necessary. State exactly which hosted goals were not demonstrated.

## Future CI and release sequence

- Pull request: minimal read-only permissions, pinned third-party actions, locked dependency restore, static checks, build, unit, isolated migrations, integration and critical browser journeys. Never expose deploy secrets to untrusted changes. Bound artifacts and redact traces.
- Candidate: run the full regression matrix, inspect dependency and secret findings, record build identity and migration compatibility. Keep the previous compatible artifact. A passing build does not publish.
- Before release: verify explicit approval, exact destination and quota; back up, validate recovery, use a scoped migration credential for reviewed additive migrations and a separate runtime role. Stop if compatibility cannot be guaranteed.
- Release: drain existing connections, deploy one immutable build, verify liveness (process), readiness (database and schema), authentication, two-user editing, offline return, role denial, history and asset versions. Resume traffic only on passing smoke checks.
- Rollback: stop new writes if correctness is uncertain. Revert to the previous compatible build without discarding accepted edits. Prefer a forward repair for incompatible migrations. Restore a backup only in isolation first, quantify the gap and obtain approval for any destructive cutover. Never silently roll back a document generation or user grant.

## Reliability and demonstration

Track active rooms, connections, lock waits, commit/ack latency, reconnects, queue pressure, rejected frames, checkpoint age, dirty search heads, storage use and redacted errors. Alert visibly for failed persistence; do not present a sleeping or unreachable server as saved. No credentials, raw frames or document text in telemetry.

**N14 drill:** for a persistent hosted demo, use restricted encrypted daily backups or equivalent recovery points within the free budget. Restore to an isolated empty target, verify schema, counts, owner invariants, generation heads, version content, scoped access and replay. Invalidate restored sessions and invitation credentials before exposure. Record backup age (target ≤24 h), recovery elapsed (≤30 min) and missing data. If unavailable, select a resettable local synthetic demo; never represent seed recreation as a backup.

**Walkthrough:** create two named synthetic teams; invite a writer and viewer, co-edit a launch note, take a writer offline through reload, reconcile after simultaneous edits, repeat with revocation and restore, discuss a passage, move a task by keyboard and export a confirmed copy. Reset only the explicitly approved synthetic target. Label all screens and recordings honestly.

Commercial service would additionally need measured capacity, multi-instance coordination, independent security review, privacy and retention governance, abuse response, monitored backups, support and incident coverage, accessibility assurance and an explicit reliability budget.
