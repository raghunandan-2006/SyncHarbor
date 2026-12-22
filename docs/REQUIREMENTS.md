# Requirements and acceptance baseline

[Phase 5B evidence](PHASE_5B.md) tracks temporary network collaboration within F07, F08, F13, F14 and F26. F09 presence, durable F14 receipts, durable F26 confirmations, restart recovery and integrated Phase 5 acceptance remain open. [Phase 5A evidence](PHASE_5A.md) records the underlying editor and deterministic in-memory schedules. The original acceptance register is unchanged.

[Phase 4 evidence](PHASE_4.md) tracks F06 and F23, including the eight-folder depth limit, document generation fence, reversible archival and the prior design's empty-folder removal rule. Populated document recovery must be verified again when collaborative content exists.

[Phase 2 traceability](PHASE_2.md) covers F01 and F02, identity aspects of N02 and N12, and cumulative F24, F25, N06, N07 and N15. Device management here means local appearance and session control. Document-copy management remains P6. The roadmap and feature count are unchanged.

[Phase 3 evidence](PHASE_3.md) maps F03, F04 and F05 to the implemented workspace lifecycle, invitations and live role policies, and reports the applicable N01, N06, N07, N12 and N15 verification.

Proposed scope, not a delivery claim. IDs are stable; the phase is the first **exit gate** responsible for the outcome, not the only phase that tests it. [Roadmap](DEVELOPMENT_ROADMAP.md) defines order; [testing strategy](TESTING_STRATEGY.md) defines the measurement protocol.

**28 functional requirements: 27 core, 1 conditional.** F01–F27 are core within the limits below. F28 requires a separate feasibility decision. Deferred extensions are outside these counts. **16 non-functional requirements** apply across phases.

See [Phase 1 evidence](PHASE_1.md) for F24, F25, N06, N07 and N15. The register below remains the acceptance baseline.

## Functional register

| ID | Gate | Capability and observable acceptance |
| --- | --- | --- |
| F01 | P2 | Register and sign in with a unique normalized email and password; invalid login reveals no account status; logout invalidates the session. |
| F02 | P2 | Edit display name and preferences, change password after reauthentication, inspect and revoke sessions, manage device data. |
| F03 | P3 | Create, switch, rename and archive a workspace; only the owner can archive or reopen it. Personal lists never include a stranger's space. |
| F04 | P3 | Issue, cancel and accept expiring one-use invitations; list and remove members; race two redemptions with one winning transaction. |
| F05 | P3 | Enforce owner, administrator, editor and viewer actions on the server; prevent owner escalation and loss of the sole owner. |
| F06 | P4 | Create, rename and move folders and documents with breadcrumbs; reject cycles, cross-space parents and depth above eight folders. |
| F07 | P5 | Edit paragraphs, headings, emphasis, lists, links and code blocks with keyboard and toolbar; undo only local edits. |
| F08 | P5 | Two signed-in editors type in the same document and see both changes without reloading. |
| F09 | P5 | Show named live collaborators, selections and carets; stale presence expires within 30 seconds without a heartbeat. |
| F10 | P6 | On a trusted device, reopen an explicitly saved, previously synced document after an offline reload; uncached items explain why unavailable. |
| F11 | P6 | Edit eligible text offline; locally confirmed edits survive tab closure and reopening with storage intact. |
| F12 | P6 | Reauthorize and resume pending updates automatically after reconnection; on permanent rejection stop and explain recovery. |
| F13 | P5 | Merge concurrent rich-text edits using Yjs; replicas converge on the same supported structure after all accepted edits arrive. |
| F14 | P5 | Replayed writes have one durable receipt and no duplicate effects; reordered dependencies trigger repair rather than silent loss. |
| F15 | P7 | Browse dated, attributed checkpoints, preview read-only and distinguish manual saves from automatic checkpoints. |
| F16 | P7 | Confirm restore against the expected head; preserve the displaced state and prevent old edits from entering the new generation. |
| F17 | P8 | Start, reply to, resolve and reopen document threads; retain discussion when an anchor disappears. |
| F18 | P8 | Mention current members in comments; deliver one in-app item per recipient and event, with read state and access-checked navigation. |
| F19 | P9 | Create boards and cards, edit title, assignee and due date, and move cards through ordered columns. |
| F20 | P9 | Reorder or transfer cards by drag, keyboard or a Move menu; after a stale move, show current order and let the user retry. |
| F21 | P8 | Find accessible workspaces by name and active documents by title or indexed body text; no unauthorized snippets or archived hits. |
| F22 | P8 | Show a member activity feed and restricted management audit trail with actor, action, target and time; no raw document bodies. |
| F23 | P4 | Archive a document, remove it from ordinary navigation and restore it from Trash with its content intact; reject writes while archived. |
| F24 | P1 | Choose system, light or dark; persist across reloads without a flash of the wrong theme where supported. |
| F25 | P1 | Establish responsive, accessible navigation and control patterns; apply N06–N07 to every later screen. |
| F26 | P5 | Distinguish unsaved, locally saved, connecting, reconnecting, syncing, confirmed, blocked and failed states; P6 verifies actual offline paths. |
| F27 | P9 | Export the authorized current server version to UTF-8 plain text and Markdown with safe filenames and a formatting-loss notice. |
| F28 | P10 | **Conditional:** private attachments only after quotas, content checks, storage isolation, authorized retrieval and cleanup pass; otherwise omit upload UI and endpoints. |

## Quality register

Targets are proposed, not measurements. Latency budgets apply to warm reference runs, not sleeping hosts. Safety assertions have no percentile exemption.

| ID | Verifiable target |
| --- | --- |
| N01 | Zero unauthorized successes or cross-workspace disclosures in the full role, lifecycle, direct-ID and socket matrix. |
| N02 | Registration, login, session rotation, revocation, forgery and throttling tests pass; no reusable secret or body in captured logs, bundles or fixtures. |
| N03 | Zero divergent final supported documents across 100 seeded duplicate, reorder, partition and recovery runs after delivery settles. |
| N04 | Zero lost server-confirmed edits under process restart with intact committed storage; zero lost locally confirmed edits after reload with intact IndexedDB. |
| N05 | Replay 1,000 deliveries of one accepted operation: one append, one receipt, no duplicate domain event; same key with changed bytes fails. |
| N06 | Target WCAG 2.2 AA; all primary flows keyboard-completable, visible focus, text contrast at least 4.5:1 (large 3:1), controls 3:1, no serious or critical automated findings. |
| N07 | At 320, 768 and 1440 CSS px and 200% zoom, no page-wide horizontal overflow or unreachable primary action; board lanes may scroll within a labeled region. |
| N08 | Local input-to-next-paint p95 ≤ 50 ms and remote input-to-visible p95 ≤ 500 ms under the reference workload. |
| N09 | Warm ordinary metadata requests p95 ≤ 300 ms; scoped search p95 ≤ 750 ms; unexpected server errors < 1% under reference load. |
| N10 | After a reachable server and valid session return, drain 100 small pending edits and converge within 10 s p95; reconnect with bounded jitter, not tight loops. |
| N11 | Previously saved editor opens offline within 2 s p95 on the reference device; quota failure never yields a false saved indicator. |
| N12 | Every accepted role change, invitation action, archive, recovery and restore has an atomic audit event; traces contain correlation IDs but not private payloads. |
| N13 | Reject oversize frames before expensive decoding; cap queues and room memory. After 100 join/leave cycles, zero abandoned connections or room timers beyond cleanup grace. |
| N14 | Restore a synthetic backup to an isolated target in ≤ 30 minutes with ≤ 24 h of potential loss for a hosted demo; otherwise use a resettable local demo, not a durability claim. |
| N15 | Every merge candidate passes type, build, unit, applicable integration and critical browser checks; no unexplained skips or unresolved critical/high exploitable findings at release. |
| N16 | Mandatory demo infrastructure costs zero; document quotas, cold starts, reset behavior and billing controls before approving a host. No paid fallback by default. |

## Product limits

- One membership role per workspace; all active documents inherit it. Shared means accessible through team membership, not a public link. No implicit guest access.
- Only previously synchronized, opted-in **document bodies** support offline changes. Administration, navigation mutations, tasks, discussions, history, global search, export and attachments require connectivity. No promise after device loss, storage eviction, explicit purge or deliberate client tampering.
- Core recovery means reversible archival. Permanent deletion, public sharing, per-document ACLs, domain SSO, self-service email recovery, outbound email/push, offline boards, native apps, end-to-end encryption, horizontal scaling and commercial SLA/compliance work are deferred. Do not advertise them. A removed or purged document still has defined sync behavior.
- Conditional infrastructure (Redis, BullMQ, external object storage, hosted demo) is not an extra functional requirement. It must earn its cost; see [decisions](DECISIONS.md).
