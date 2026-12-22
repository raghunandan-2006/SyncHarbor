# Synchronization contract

## Phase 5A local replica

The [schema package](../packages/editor/index.ts) registers named `body` XML fragment, schema version 1, and a single collaborative undo plugin. Paragraphs, headings and list/item nodes map to Y.XmlElement children. Y.XmlText stores text and inline attributes for emphasis and links. ProseMirror transactions are reconciled into the Yjs structure by y-tiptap. Its local binding origin is `ySyncPluginKey`. The test transport applies binary diffs with a distinct remote origin, so the undo plugin excludes independent peer operations. Local changes within the default 500 ms capture window may be grouped. Undo and redo end when the editor is disposed and cannot cross a document identity or generation.

The empty Phase 5A browser replica has no server checkpoint. It opens for an active authorized route and releases resources on switching, grant change, error, offline transition or session expiry. All body changes are in memory and labeled temporary/unsaved. The browser unload and voluntary link/workspace navigation warnings are best-effort. Refresh, browser history traversal, forced access loss and process termination can discard material. The state-vector and duplicate/reorder tests exercise Yjs independently of the network. The server-side empty generation must be converted once to a validated checkpoint before online content acceptance. Keep the original receipt and generation invariants below.

### Differential repair finding

The initial randomized formatting experiment reached equal ProseMirror bodies with unequal Yjs deletion sets at seed 2. Integrating concurrent formatting changes can create additional cleanup delete ranges on the receiving replica. The corrected test delivers those generated differences in bounded rounds using `Y.encodeStateAsUpdate(source, Y.encodeStateVector(receiver))`. All 100 deterministic schedules converge on the supported structure and Yjs snapshots, including deletion sets. State-vector equality alone cannot establish this result.

For P5B, distinguish transient dependency buffering and generated cleanup from admitted user operations. During join and gap repair, exchange authorized differences containing required delete ranges as well as new structs. Validate and bound the candidate before modifying the live room. P5C must establish how merge-generated cleanup becomes part of the durable accepted checkpoint/tail and is recoverable after restart. Bind each durable receipt to its original immutable operation bytes and generation. Require convergence across replay, repair, restart and compaction, with no silent loss of unresolved dependencies. The five-round model repair cap is an experiment bound and does not establish a production retry or acknowledgement policy.

Phase 4 adds persistent document identity, positive revision, archive state and a deferred generation pointer. New metadata creates a server-owned empty logical generation with head 0. Recovery advances the generation, retaining earlier rows. Every metadata change takes the existing grant and workspace fence. The empty marker requires a Phase 5 migration to a validated Yjs baseline before content is accepted. Retest the same recovery boundary with populated checkpoints in P5–P7.

Phase 3 establishes the server-side workspace and membership fences used by the later synchronization contract. Removal increments the membership revision and records its last removal revision. Rejoining reactivates the existing row with a new revision. Archive increments active grant revisions and prevents ordinary access until reopening. These live rules cover current HTTP operations. Document generations, room access, offline storage and replay remain future phases.

**A keystroke, a local save and a shared save are three different events.** F07–F16 and F26 depend on preserving that distinction. This is a proposed protocol, not a tested provider.

## Boundaries and invariants

- One Y.Doc per open tab, document and generation. A fixed Tiptap schema binds to a named Yjs fragment. Seed the initial document **once on the server**. Never reinsert default content on editor mount. Disable StarterKit's competing undo history; track local origins only.
- One **generation** identifies a collaboration lineage. One **sequence** orders committed records within it. A Yjs **state vector** describes known client clocks for differential exchange; it is not a receipt, a permission, a complete equality test or a version number. Deletions require update data too.
- A client operation has a random stable ID, immutable bytes, document, generation, schema version and author scope. The server derives the actor from the session. At-least-once delivery with durable deduplication gives one recorded effect **per ID**, not exactly-once networking. Yjs idempotence protects the body, not audit or notification side effects.
- Only admitted, committed updates reach other clients. No optimistic room broadcast. Acknowledgement means the transaction committed, not that every peer rendered it. A client says **Synced** only after join catch-up, no buffering, no outstanding local operations and a confirmed contiguous server watermark.
- The working copy is not the authoritative base for server repair. Never upload an entire cached replica as a shortcut for missing receipts. Reauthorize before returning protected diffs or accepting pending work. Metadata, permissions, archive and restore are commands, not CRDT fields.

## 5. Real-time editing

```mermaid
sequenceDiagram
  autonumber
  participant A as Editor A
  participant G as Gateway and room
  participant P as PostgreSQL
  participant B as Editor B
  A->>G: Join with session, document and known generation
  G->>P: Check current read and edit rights, load head
  P-->>G: Authorized checkpoint and tail
  G-->>A: Generation, missing state and watermark
  B->>G: Join independently
  G->>P: Check B and read current head
  G-->>B: Authorized state and watermark
  A->>A: Apply edit and enqueue stable operation
  A->>G: Submit update
  G->>G: Validate candidate without changing live state
  G->>P: Fence, reauthorize, append and commit
  P-->>G: Committed sequence
  G-->>A: Receipt for operation and sequence
  G-->>B: Committed update if still authorized
  B->>B: Apply remote origin without echo
  B-->>G: Ephemeral selection
  G-->>A: Authorized presence, never persisted
```

Serialize join and subscription against a room watermark: register a bounded buffer, capture head H, send checkpoint plus tail or diff through H, then release buffered records above H in order. Revalidate before egress. Slow clients rejoin instead of holding unbounded buffers. An ack for a later sequence does not fill earlier gaps. Periodic server head checks, join and visibility resume repair missed broadcasts even if no later edits occur.

## 6. Offline editing and reconnection

```mermaid
sequenceDiagram
  participant U as Writer
  participant T as Browser tab
  participant I as IndexedDB
  participant G as SyncHarbor
  U->>T: Make available offline on trusted device
  T->>G: Check session, grant and current head
  G-->>T: Authorized baseline and offline eligibility
  T->>I: Commit scoped baseline and watermark
  Note over T,G: Network unavailable
  U->>T: Edit cached document
  T->>I: Atomically append local update and pending ID
  I-->>T: Transaction complete
  T-->>U: Saved on this device
  U->>T: Reload offline shell
  T->>I: Rebuild baseline, tail and pending work
  T->>G: Reconnect and reauthorize before upload
  alt Same grant and generation, edit allowed
    G-->>T: Committed catch-up and receipts
    T->>G: Retry remaining original operations in order
    G-->>T: Durable acknowledgements and head
    T->>I: Reconcile confirmed records atomically
    T-->>U: Synced after gap check
  else Session expired
    G-->>T: Sign in again
    T-->>U: Lock copy and preserve private queue
  else Grant lost or generation replaced
    G-->>T: Reject stale work without applying it
    T-->>U: Restrict or offer authorized comparison
  end
```

### Device protocol

1. **Opt in online.** The worker pre-caches a versioned, identity-free shell. Cache only selected documents after a successful baseline transaction. Namespace data by installation, account, workspace, document, generation and grant revision. Store minimal display metadata, last verified role and expiry, not reusable login credentials. Without opt-in, collaboration is memory-only; warn when disconnected or closing with outstanding edits. Never silently enable a private cache.
2. **Offline eligibility.** Require a trusted profile, same last active account, no logout marker and an unexpired local eligibility window (proposed seven days from online verification, independent of session lifetime). Only a previously verified writer can edit; a viewer can only read. After expiry lock viewing and editing, retain pending data for same-account online verification. Local time checks are usability controls, not security against a device owner.
3. **Local journal.** On input, render optimistically and show Saving. Persist an append-only local update and outbox reference in one IndexedDB read-write transaction, with a per-document auto-increment order. Only on completion show local save and allow transmission. Do not rely on unload, network events or a background worker. A crash before commit can lose unconfirmed input. Use an ordered writer; prevent dependent operations overtaking a failed one.
4. **Multiple tabs.** Give every tab a distinct Yjs client identity. Share the scoped journal, never overwrite it with a last-writer snapshot. BroadcastChannel carries invalidation hints, not credentials or proof of saving; reread on focus and periodic catch-up if unavailable. Each tab may retry the oldest pending ID; duplicate submission is safe. Apply remote and replay origins without re-enqueueing. Only compact a covered local prefix transactionally, preserving every pending record and later tail. Coordinate database upgrades with other tabs and prompt reload if blocked.
5. **Catch-up.** Rehydrate the last **committed** baseline and tail separately from the optimistic view. Request server-to-client differences against that committed base, or a full authorized checkpoint if the cursor was compacted. Apply committed data, overlay pending updates once, then retry original IDs oldest-first, one in flight per document per sender. On ack atomically record the server sequence and bytes before removing the pending reference. A lost ack or tab crash repeats the same ID. Persist only contiguous watermarks; buffer a bounded gap or resync. Recheck the head before displaying Synced.
6. **Long gaps.** Refresh session, grant, generation, schema and protocol first. On an incompatible old schema, retain untouched bytes and require a compatible migration or an authorized read-only recovery view; never silently coerce or discard. Retain old shell support during upgrades. Do not require background sync support for eventual delivery: reopening the app is sufficient.

## 7. Persistence and replay

```mermaid
flowchart TD
  In["Incoming update"] --> Check{"Bounded, authenticated and scoped?"}
  Check -->|No| Deny["Reject without room mutation"]
  Check -->|Yes| Candidate["Prepare isolated candidate at known head"]
  Candidate --> Fence["Lock and recheck session, grant, lifecycle and generation"]
  Fence --> Valid{"Still authorized?"}
  Valid -->|No| Deny
  Valid -->|Yes| Receipt{"Operation receipt?"}
  Receipt -->|Matching actor and digest| Ack["Return committed receipt"]
  Receipt -->|Different payload or actor| Deny
  Receipt -->|New| Ready{"Head current and dependencies resolved?"}
  Ready -->|No| Repair["Rebuild or request missing predecessors"]
  Ready -->|Yes| Tx["Append bytes, receipt and head in one transaction"]
  Tx --> Commit{"Commit confirmed?"}
  Commit -->|No or unknown| Retry["No success signal; retry same ID"]
  Commit -->|Yes| Publish["Advance room and notify authorized peers"]
  Publish --> Ack
  Publish --> Snap["Build and verify immutable checkpoint"]
  Snap --> Prune["Advance baseline then prune covered tail only"]
```

- Preflight session and scope before allocating a room. For a known matching receipt, skip costly preparation but still reauthorize under the fence. Validate binary format, schema, resulting supported nodes, decoded size and complexity on an isolated clone, with resource limits. Never mutate live state on invalid data. A head race requires rebuilding, not appending a stale candidate. If a commit outcome is unknown, invalidate the room and reread durable state.
- **Reordering:** Yjs updates can merge irrespective of order once dependencies arrive. Do not checkpoint partially integrated state. For missing causal predecessors return retryable NEED_BASE without ack; replay earlier journal entries or rejoin. P5 must prove detection of unresolved structs **and delete ranges** with the chosen Yjs release or use a supported, tested alternative that retains all unresolved bytes through restart and compaction. Do not rely on undocumented internals silently. Block release if this invariant cannot be shown.
- **Checkpoints:** initial proposal every 100 accepted updates or five dirty minutes, plus explicit saves and pre-restore. Build from a captured durable prefix, rehydrate independently and compare represented content and causal state. In one transaction publish the verified baseline only if still appropriate; preserve the later tail, receipts, labeled versions and active readers. Read a consistent snapshot for rebuilds. Crash before publication leaves the old path valid; crash after publication allows idempotent cleanup. Keep the latest verified baseline and a recoverable prior checkpoint plus its needed tail.
- **Restarts:** discard in-memory rooms, rebuild from a verified baseline and contiguous tail, verify the head, then admit clients. On corruption fail closed and alert; never initialize a blank replacement. A crash after commit but before broadcast is repaired by head comparison and idempotent replay.

## Conflict and failure policy

| Condition | Server decision | User-visible behavior and recovery |
| --- | --- | --- |
| Simultaneous edits to same paragraph | Merge supported text updates; preserve both authorized histories | Local undo affects only local changes. Show collaborators; use history for semantic mistakes. |
| Timeout, sleeping host, transient disconnect | No invented receipt; heartbeat every 10 s, expire awareness by 30 s | Show Reconnecting, retry with full jitter up to 30 s, reset after success, retry immediately on manual request or confirmed network return. |
| Expired or revoked session | Close socket; no data until authenticated | Lock cached content and pause retries. Resume only for verified same account and current rights. Explicit logout follows device purge policy. |
| Membership removed, including removal and re-add | Reject previous grant, disconnect and invalidate subscriptions | On confirmed loss purge old scoped content and queue across tabs. No export or automatic replay. A later grant starts fresh. |
| Writer becomes viewer or grant revision changes | Stop prior writes and require fresh join | If still allowed to read, show current state read-only as appropriate. Isolate old pending work; no replay or copying into a shared document without fresh edit rights and explicit review. |
| Archive or delete while offline | Freeze archived lineage, or reject missing/purged target without resurrection | Hide archived copy, quarantine pending bytes until authorized recovery. On confirmed permanent loss purge. For ambiguous unavailable responses lock and revalidate rather than assuming deletion. |
| Workspace archived then reopened | Block ordinary access while archived and advance grant revisions | Lock affected copies. Recheck rights on reopening; never replay the former grant automatically. |
| Recovery from Trash or version restore | Advance generation; reject old-generation submissions | With current read rights compare a separate local draft to the new state; only an authorized editor may manually reapply selected text as fresh edits. Never automatically merge generations. |
| Quota, storage denial or failed transaction | No local success assumption | Stop accepting new input, retain unsaved buffer in memory, explain risk, offer retry or freeing synced copies only. Never evict pending work automatically for space. |
| Oversize, unsupported or repeatedly invalid edit | Reject without applying; stop blind retry | Preserve restricted draft, show actionable limit or update requirement. Do not send dependent edits past a rejected operation. |
| Multiple devices signed into different accounts | Bind every operation to verified session and resource | Never mix account journals, cached titles, tabs or notifications. |

### Safe version restoration

A preview identifies a specific immutable version and current expected generation/head. Require an explicit warning about other editors. Under the write fence reauthorize, compare both expected values, save the displaced head, decode and validate the chosen checkpoint, create a **new** generation seeded from that content with fresh Yjs identities, update the current pointer, invalidate search, detach old anchors and audit atomically. A concurrent commit wins first and makes the confirmation stale, or loses to the restore and receives GENERATION_CHANGED. Notify and rejoin all tabs after commit. Undo cannot cross this boundary. Recovery from document archive uses the same generation barrier, seeded from the frozen content.

See [API](API_DESIGN.md), [data constraints](DATABASE_DESIGN.md), [security limits](SECURITY.md) and [fault tests](TESTING_STRATEGY.md).
