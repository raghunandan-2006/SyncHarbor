# Architecture · one application, two consistency models

**P5B implementation.** The Nest application owns a `ws` server on its existing HTTP listener and shares session authentication and workspace fences with REST. A bounded process-local room registry holds one validated Y.Doc per active document generation. Synchronous room integration occurs under the workspace fence, and each delivery independently rechecks permission. Vite forwards the collaboration path to the same API. The browser provider binds the existing editor directly to its scoped replica. See [protocol and lifecycle](SYNCHRONIZATION.md#phase-5b-temporary-network-protocol). PostgreSQL owns metadata, sessions, grants and generations. Room bodies are temporary. One process is the supported deployment model for this checkpoint.

**P5A implementation.** [Shared editor schema](../packages/editor/index.ts) binds Tiptap and Yjs to the `body` fragment. [DocumentEditor](../apps/web/src/DocumentEditor.tsx) owns a fresh in-memory Y.Doc and editor, and destroys both on unmount. The existing resource detail route verifies active server metadata, membership and lifecycle. The React key includes identity, session, workspace, grant revision, document UUID and generation. Metadata changes retain the same lineage. The ProseMirror view is a projection of the bound Yjs state. The server still owns document metadata and empty logical generations. The protocol boundary, checkpoint migration, receipts and presence follow P5B–P5D. No content persistence is available yet.

Phase 4 extends the existing relational API using [resources.ts](../apps/api/src/resources.ts) within the workspace transaction boundary. Document IDs identify metadata and the current generation pointer. Folder edges, resource revisions and lifecycle remain server-owned. Metadata is read in bounded workspace-scoped queries. The empty generation is created by the server and recovered atomically with resource metadata. Phase 5 must establish the actual content checkpoint and eventual collaboration write fence against this pointer. See [Phase 4](PHASE_4.md).

**P3 implementation.** The existing Nest process contains a workspace controller with scoped live membership readers, a shared role policy, workspace row locks and an insert-only transactional event writer. PostgreSQL remains the authority for identity and tenant grants. The browser enters the real workspace dashboard after confirming /me and uses account/session/workspace/grant-scoped Query entries. Independent tabs announce invalidation and the active view rechecks on focus and polls while online. The public preview remains available as an explicitly labeled sample. Folder, editor and board functionality follows the later phase gates.

**P2 implementation.** [Account routes](API_DESIGN.md) share one Nest process and PostgreSQL pool with health checks. A Vite proxy keeps browser traffic same-origin. IdentityController coordinates the guard, password work, throttles and transactions. The contracts package now includes safe account views and request shapes. The browser reads /me on entry, holds the view in memory and uses a session-scoped Query cache for device rows. Cross-tab messages trigger fresh verification. No workspace or offline trust is inferred. The P1 notes and later logical diagrams below describe other checkpoints.

**Decision:** a browser client, one modular NestJS process and PostgreSQL. Multiple people and tabs can connect to the same process. Splitting services now would turn local permission checks and atomic writes into distributed transactions without an observed bottleneck. [Decisions](DECISIONS.md) records alternatives.

## 1. High-level system

```mermaid
flowchart LR
  subgraph Device["Each browser profile"]
    UI["React workspace"]
    Editor["Tiptap and Yjs replica"]
    Local[("IndexedDB: opt-in copies and outbox")]
    Shell["Service worker: static shell only"]
    UI --> Editor
    Editor <--> Local
    Shell --> UI
  end
  subgraph Service["One origin and one application process"]
    HTTP["HTTPS REST"]
    WS["WSS sync gateway"]
    Policy["Session and action policy"]
    Domain["Domain services"]
    Rooms["Live rooms and presence"]
    HTTP --> Policy
    WS --> Policy
    Policy --> Domain
    Domain --> Rooms
    Rooms --> WS
  end
  UI <-->|Metadata and commands| HTTP
  Editor <-->|Updates and awareness| WS
  Domain <--> PG[("PostgreSQL: authority")]
```

The diagrams are logical, not deployed infrastructure. Public pages and the editor shell can share the same build. The service worker caches versioned assets and an identity-free navigation fallback, never private API responses. Same-origin hosting simplifies cookies, socket origin checks and offline navigation.

## 2. Backend modules

```mermaid
flowchart TB
  REST["REST controllers"] --> Identity["Identity and sessions"]
  REST --> Workspace["Workspaces and memberships"]
  REST --> Docs["Documents and folders"]
  REST --> Tasks["Boards and tasks"]
  REST --> Threads["Discussions"]
  REST --> Reads["Search and activity"]
  REST --> Inbox["Notifications"]
  Socket["Socket gateway"] --> Sync["Sync and room coordinator"]
  Socket --> Identity
  Sync --> Docs
  Docs --> Policy["Authorization policy"]
  Tasks --> Policy
  Threads --> Policy
  Reads --> Policy
  Inbox --> Policy
  Workspace --> Policy
  Policy --> Access["Scoped session and membership readers"]
  Threads --> Inbox
  Docs --> Content["Content store and checkpoints"]
  Sync --> Content
  Workspace --> Audit["Audit writer"]
  Docs --> Audit
  Tasks --> Audit
  Threads --> Audit
  Content --> DB[("PostgreSQL transaction boundary")]
  Audit --> DB
  Access --> DB
```

Arrows show important calls, not every repository. Controllers parse input; use cases enforce invariants in a transaction. The policy evaluates actions against scoped readers, not controllers or other services calling back into it. Identity owns session mutation. Workspaces own invitations and roles. Documents own metadata and lifecycle; a shared content store handles accepted update bytes, consistent reads, generations and checkpoints. Sync owns transport, per-room serialization and transient presence, never grants access. Tasks own ordering. Discussions resolve mentions; notifications store inbox items. Audit exposes a redacted activity projection. Search reads authorized projections, not live rooms.

## Ownership and transitions

| State | Authority and mutation | Disposable or recoverable copies |
| --- | --- | --- |
| Session, workspace, membership, lifecycle, metadata, tasks, comments | PostgreSQL, scoped REST commands with revision checks | TanStack Query in memory; invalidate on mutation, rights change, logout and reconnect. Never use it as an offline write queue. |
| Document body | Accepted Yjs checkpoint plus subsequent updates in PostgreSQL for one generation; only sync writes except controlled seed/restore | Room replica rebuilt on demand. Local replica can contain **unaccepted** work. Never save editor JSON back via REST. |
| Local pending work | A device's IndexedDB transaction is the only durable copy until acknowledged | Each tab has its own Y.Doc and connection; cross-tab notices prompt a reread. Neither the service worker nor a peer grants server acceptance. |
| Search text, snippets and activity | Derived, scoped server reads | Rebuild from accepted state. Search may lag; permissions may not. |
| Presence, carets, connection health | Ephemeral connection state with server-bound identity and TTL | No persistence or audit of cursor movements. |
| Theme, panels, route | User preference, React state and navigation | Store only non-sensitive theme locally by default. Do not mirror editor state in a global store. |

## Coordination choices

- **Ordinary writes:** REST, optimistic revision or explicit idempotency key where retry is unsafe. Role mutations, restore and lifecycle changes share a serialization boundary with sync commits. PostgreSQL constraints remain the final defense against races.
- **Content:** merge text, not business intent. Offline edits may yield a surprising but convergent sentence. Offer history and human review. Never merge membership, title, deletion, task order or a restored generation as text.
- **Read paths:** pin a committed head when exporting, indexing or previewing; scope every lookup, including downloads, inbox links and search. Return a clear stale indicator while a projection catches up.
- **Post-commit work:** notifications and audit rows that must exist are written with the command. A single in-process loop can scan dirty search heads and overdue checkpoints from durable rows, with bounded batches and retries. Wakeups can be lost; scan on startup. No fire-and-forget durability assumption.
- **Failure isolation:** database unavailable means no new server confirmations. Pause writes, evict suspect room state and force rejoin after recovery. Offline-capable users can still work within [device limits](SYNCHRONIZATION.md). A crashed room has no unique accepted data.
- **Scale boundary:** one active process, limited rooms, bounded validation work and a conservative per-workspace write fence. Measure lock waits and event-loop delay. Before running replicas, design distributed fencing, ordered catch-up, revocation propagation and subscription recovery; sticky routing or Pub/Sub alone is insufficient.

## Code organization

The [P1 slice](PHASE_1.md) established apps/web, apps/api and packages/contracts. P2 extends the shared health and error types with identity contracts.

One repository with a web application, an API application and a small shared protocol/schema package for DTOs, editor schema versions, error codes and test vectors. Keep server policy, database entities and environment handling out of browser bundles. Prefer module-owned repositories and explicit transaction contexts over shared mutable globals. Enforce import boundaries in P1 and demonstrate them with one vertical slice before expanding.

See [data model](DATABASE_DESIGN.md), [wire contracts](API_DESIGN.md), [permission checks](AUTHORIZATION.md) and [hosting](DEPLOYMENT.md).
