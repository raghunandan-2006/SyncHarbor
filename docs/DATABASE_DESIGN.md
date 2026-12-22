# PostgreSQL design

Phase 5B uses schema version 1 and all four existing migrations. The logical empty generation is verified under the account and workspace fences before a temporary server room creates its empty Yjs paragraph. All body bytes reside in process memory. P5C must establish the persisted baseline, accepted tail, receipts and generation-ordered checkpoints before durable content acceptance. Persistent migration 0004 deployment remains separately gated.

## Phase 4 implementation

[Migration 0004](../apps/api/prisma/migrations/202612210004_documents/migration.sql) adds Folder, Document and DocumentGeneration. Each resource has an immutable UUID, workspace, nullable parent, normalized name or title, immutable creator and creation time, latest modifier and modification time, positive revision and paired archive timestamp/actor. References restrict deletion and key changes. Both parent foreign keys include workspace ID, including the self-relation on Folder. An immediate check rejects self-parenting. Creator, modifier and archive attribution reference Account.

An adjacency list stores one edge per folder. Under the workspace lock, bounded recursive CTEs walk destination ancestors and the moved folder's subtree, including archived children. A folder may occupy depths 1–8 and a document may reside in a depth-eight folder. An ancestor chain must reach the root, contain active folders and exclude the moved folder. The resulting destination depth plus subtree height cannot exceed eight. All server metadata writes share this fence with membership and workspace lifecycle changes. PostgreSQL independently rejects foreign parents and self-parenting. Longer cycles, depth, active-parent rules and empty-folder removal are enforced by the fenced application operation.

Sibling lookups use indexes on workspace, parent, archive time, label and ID. Titles and folder names follow the 1–64 NFC code point workspace-name rules. Duplicate labels are permitted, with UUIDs providing identity. A workspace is bounded to 500 folders and 2,000 documents, including archived rows, so complete active and Trash lists have explicit maximum sizes. This keeps the tree usable without repeated child requests. The caps are checked under the same lock as creation.

DocumentGeneration records a server-seeded empty baseline (schema version 1, head sequence 0). The document's deferred composite pointer references its own generation. Creation inserts both rows atomically. Recovery creates a new empty lineage and advances the pointer in one transaction. Earlier generation rows are retained. The marker represents the Phase 4 empty logical state. Phase 5 must introduce and verify the actual Yjs checkpoint representation before accepting content updates.

Removing a document sets its archive fields and leaves its parent and generation intact. Only empty folders may be archived, with archived children counted. Consequently no inherited deletion or automatic descendant restoration exists. Recovery preserves the original parent when available, otherwise uses the root. A missing parent is prevented by the restricted foreign key in normal operation. If a retained parent is already archived in legacy data, root fallback is safe. Identical sibling labels need no rename during recovery. There is no physical-delete capability for runtime.

Adjacency lists use inexpensive single-edge updates and ordinary foreign keys. Materialized paths would make ancestor lookups cheap but require changing descendant paths on moves. Closure tables store every ancestor/descendant pair, reducing traversal cost while increasing write amplification and constraint complexity. Nested sets make subtree range reads efficient but need interval rewrites and coordinated ordering. The eight-level limit and workspace transaction fence make adjacency lists a suitable baseline.

## Implemented schema · P3

The third migration adds Workspace, Membership, Invitation and WorkspaceEvent. Workspace carries its name, revision and archived timestamp. Membership uses a composite primary key (workspaceId, accountId), a database role enum, removal timestamp, grant revision and last removal revision. The account/removedAt index supports personal lists. A partial unique index permits at most one active owner. Deferred constraint triggers require an owner at commit and prevent membership identity changes. Workspace creation and ownership swaps satisfy both constraints inside one transaction. Foreign keys restrict destructive deletes and ID changes.

Invitation stores a unique SHA-256 token digest, issuer, scoped membership foreign keys, role excluding owner, issuance, expiration, revocation, consumption and redeemer. The redeemer membership foreign key is deferred to permit consumption followed by membership insertion. Checks constrain lifecycle timestamps, mutually exclusive consumption and revocation, and the 24-hour lifetime. Workspace and expiry and workspace and issuer indexes support pending management. Rejoining updates the existing composite membership row.

WorkspaceEvent stores workspace, actor, event kind, optional target UUID, request UUID and timestamp with a workspace/time/ID index. The runtime role has insert-only event privileges and no delete or schema modification grants. Events commit in the same transaction as successful actions. Identity denials remain redacted request diagnostics. The application enforces tenant reads and commands with scoped queries and current grants. PostgreSQL RLS is deferred. Composite keys and constraints protect relational integrity.

Scoped operations use the existing account lock and then a PostgreSQL workspace row lock scoped by preliminary membership. Reads take the same fence and query current grants after locking. The transaction uses PostgreSQL's default Read Committed isolation. After waiting for a competing command, the next statement sees its committed state. Different workspaces can progress independently except for commands from the same account. Long-running work, network I/O and password hashing stay outside the workspace lock. See [Phase 3 evidence](PHASE_3.md).

## Identity schema · P2 historical checkpoint

[Schema](../apps/api/prisma/schema.prisma) and [migrations](../apps/api/prisma/migrations) define only identity. The first transaction creates Account with a generated UUID and unique canonical email. Profile and Credential each use the same account UUID as primary and foreign key, enforcing at most one row each. Registration inserts both plus an event before commit. Only the application transaction ensures at least one dependent row. Profile and credential revisions start at one. Canonical case, valid theme, hash family, bounded names and positive revisions have database checks. Validation at the edge is stricter.

The second transaction adds Session and SecurityEvent. Sessions store fixed-length hexadecimal SHA-256 digests, UTC timestamptz(3) instants, nullable revocation and a 12-hour maximum lifetime. The digest unique index supports cookie lookups. A composite account and expiry index narrows active-session scans before filtering revocations and idle time. A small per-user sort is cheaper here than maintaining a second ordering index. Security events have a time index for retention review. Each index costs storage and extra writes. No raw IP or user agent history is stored.

Account deletion cascades to profile, credential and sessions. Events preserve the action with a null account reference. ID updates are restricted. Runtime has no delete privilege. There is no account deletion API. A per-account transaction advisory lock serializes login issuance, password replacement and protected mutations. Recheck state inside the lock. Potential key collisions only serialize unrelated commands. Password derivation occurs before acquiring the lock. A parameterized email-only insert with ON CONFLICT uses the unique index to pick one winner without granting writes to account flags.

[Setup](../scripts/database.mjs) uses the pre-existing local bootstrap role solely for database administration. Separate non-administrative migration credentials own the tables. Runtime receives schema usage, restricted identity DML and insert-only event fields. No public database creation, temporary tables or public schema creation for runtime. Each cluster has independent credentials. Test runs create a random database on the isolated test cluster, migrate the first version, seed a synthetic account, deploy the second version, deploy again, verify the seed and migration count, then remove only that database after the runner exits. The development and persistent test volumes are preserved.

The following overview and P1 note are historical or future design outside this implemented subset.

Logical model, not migrations. Use opaque server IDs, UTC timestamps, explicit foreign keys, bounded fields and parameterized access. IDs are locators, not capabilities. Workspace rows carry a revision and archive state. Mutable relational resources carry a revision for optimistic concurrency. Store bytes as binary, not base64 strings or an ever-growing JSON document.

## Phase 1 infrastructure

See [local database setup](../README.md) and the [outage check](PHASE_1.md). P1 used the PostgreSQL driver adapter for a read-only probe with no business tables. P2 introduced the first migrations and role separation.

## 3. Entity relationships

```mermaid
erDiagram
  ACCOUNT ||--o{ SESSION : holds
  ACCOUNT ||--o{ COMMAND_RECEIPT : submits
  ACCOUNT ||--o{ MEMBERSHIP : joins
  WORKSPACE ||--|{ MEMBERSHIP : includes
  WORKSPACE ||--o{ INVITE : offers
  ACCOUNT ||--o{ INVITE : issues
  WORKSPACE ||--o{ FOLDER : contains
  FOLDER o|--o{ FOLDER : parents
  WORKSPACE ||--o{ DOCUMENT : scopes
  FOLDER o|--o{ DOCUMENT : organizes
  DOCUMENT ||--|{ GENERATION : branches
  GENERATION ||--o{ DOC_UPDATE : accepts
  GENERATION ||--o{ RECEIPT : remembers
  GENERATION ||--|{ CHECKPOINT : seeds
  CHECKPOINT ||--o| VERSION : labels
  DOCUMENT ||--o{ THREAD : discusses
  THREAD ||--|{ COMMENT : contains
  ACCOUNT ||--o{ COMMENT : writes
  COMMENT ||--o{ MENTION : references
  ACCOUNT ||--o{ MENTION : receives
  ACCOUNT ||--o{ NOTIFICATION : reads
  WORKSPACE ||--o{ NOTIFICATION : scopes
  WORKSPACE ||--o{ BOARD : contains
  BOARD ||--|{ LANE : orders
  LANE ||--o{ CARD : holds
  MEMBERSHIP o|--o{ CARD : assigned
  WORKSPACE ||--o{ AUDIT_EVENT : records
  DOCUMENT ||--o| SEARCH_ENTRY : projects
  DOCUMENT ||--o{ ATTACHMENT : allows
```

ATTACHMENT is conditional. Relationships show primary ownership; actor keys, workspace keys and revision fields are specified below. Avoid destructive cascading across history.

## Tables and constraints

| Group | Important fields and invariants |
| --- | --- |
| Account, session | Unique normalized email, password hash, display name, preferences, status. Session stores unique token digest, account, issued/last-active/absolute expiry, revocation and CSRF binding. Index active sessions by account and expiry. |
| Command receipt | Unique (actor, route, scope, idempotency key), request digest, non-secret result reference, expiry index. Retain 24 h for REST retries. Separate from generation-scoped sync receipts. |
| Workspace, membership | Unique (workspace, account), role enum, active/removed state and monotonically increasing grant revision. Exactly one active owner: partial unique index enforces **at most** one; create with owner atomically, check **at least** one at transaction end via deferred constraint trigger. Never allow ordinary owner demotion. |
| Membership continuity | Record the last removal revision even after reactivation. A device presenting an earlier revision must purge that ended grant; a role-only change instead requires current-rights review. Keep this check private to the account. |
| Invite | Workspace, issuer, target role, unique token digest, expiry, revoked/consumed timestamps and redeemer. Lock at redemption, recheck issuer authority and existing membership; consume once. No plaintext token storage. |
| Folder, document | Workspace, optional parent folder, name/title, creator, revision, archived time and actor. Document points to current generation and records schema version there. Composite parent FK (workspace, folder) prohibits foreign parents. Index siblings by workspace, parent, normalized name and ID. |
| Generation | Key (document, generation), schema version, head sequence, baseline checkpoint reference, created by/at, source version on restore. Seed sequence 0. Current-generation FK is scoped to the document and deferred for atomic creation. |
| Doc update | Primary key (document, generation, sequence); actor, operation ID, binary update, accepted timestamp. Append only until verified compaction. Sequence is a server persistence cursor, not a Yjs client clock. |
| Receipt | Unique (document, generation, operation ID); actor, payload digest, committed sequence and time. Same actor and exact bytes only for replay. Keep independently of pruned updates for the generation's lifetime. |
| Checkpoint, version | Immutable full Yjs state, covered sequence, schema, digest, creation time. Unique (document, generation, covered sequence); version labels a checkpoint with reason, actor or system and display time. Reuse existing checkpoint/label at identical heads. Keep every labeled state and restore provenance. |
| Thread, comment, mention | Document, generation, optional Yjs relative start/end, status and revision; bounded plain comments with author and timestamps. One mention per (comment, recipient). Unresolved anchors become document-level references, never silently retargeted. |
| Notification | Workspace, recipient, event key, target, read time; unique (recipient, event key); index inbox by recipient, created time and ID. Resolve authorized labels at read time. |
| Board, lane, card | Scoped board with order revision; ordered lanes and cards, title, optional active assignee and due date. Composite keys enforce same board and workspace. Unique deferrable sibling positions; index by lane and position. |
| Audit event | Workspace, optional actor, action, target type and ID, server time, correlation ID, allowlisted change facts. Insert-only application privilege; index (workspace, time, ID). Identity failures use separate redacted security telemetry. |
| Search entry | One row per active document, generation, indexed sequence, title revision, extracted plain text and weighted search vector. GIN vector index; workspace/name indexes for scoped navigation. Rejoin current access and lifecycle at query time. |
| Attachment, if approved | Workspace, document, uploader, random storage key, byte count, verified type, scan state, checksum, expiry. Only ready objects are downloadable through authorized requests. No public object URL. |

## Transactions and contention

1. For a protected write lock the session row for shared access, then the workspace row for update, then relevant membership, document/generation or board rows in stable ID order. Session revocation conflicts with the first lock; membership and lifecycle commands take the same workspace fence. Re-evaluate policy inside, not just before, the transaction. Avoid network waits under locks.
2. For content, prepare a bounded candidate outside the transaction against a known head. Recheck generation, head, grant and receipt inside; on head change rebuild and retry within a cap. Insert receipt, update and head advance together. A unique collision cannot produce a second effect. [Sync](SYNCHRONIZATION.md) specifies ack, recovery and pruning.
3. Validate folder moves by recursive ancestor and subtree checks under the fence, including resulting descendant depth. Reject self-parenting and cycles. Only empty folders may be removed; archived children count. Recover documents to their existing parent or workspace root if unavailable.
4. Invitation redemption, ownership transfer, role change, audit and required inbox effects commit or roll back together. Removal clears active assignments and revokes invitations issued by that member. Use soft removal to preserve attribution. Prevent stale retries from reinstating a removed grant.
5. A board move locks the board, checks expected revision and destination neighbor, rewrites affected contiguous positions, then increments the board revision. Integer positions simplify small boards; revisit ranking only if measured lock time requires it.
6. Search projection compares current generation, sequence and title revision before publishing. Reject stale worker output. On restore/archive invalidate the old projection in the transaction; scan missing or dirty rows after restart. Exclude cross-generation hits even during lag.

## Durability, retention and migrations

- Use normal durable PostgreSQL commits; no unlogged update tables or application-level early ack. Database loss is different from a process restart. See [recovery](DEPLOYMENT.md).
- Initial demo limits: 1 MiB encoded document state, 64 KiB per submitted update, 20 labeled versions per document as a **soft warning**, not permission to delete history. Alert at 80% of a verified storage quota. At capacity stop growth with a clear error, preserve accepted data and pending work. Measure before changing caps.
- Archive is reversible and retains data. No automatic hard deletion of content or receipts in core. Explicitly reset synthetic environments only under an approved reset procedure. Expire sessions and expired invite secrets; retain minimal audit facts for the demo lifecycle.
- Prisma owns reviewed migrations. Use checked SQL migrations for partial indexes, deferred constraints, triggers, full-text indexes and locks where needed. Validate fresh install and upgrade from a seeded prior schema; expand, backfill, verify, switch, then contract only after old clients are safe. Back up before destructive changes. Never use a schema reset as upgrade recovery.
