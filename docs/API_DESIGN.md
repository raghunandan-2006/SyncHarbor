# API and event design

Phase 5B adds an authenticated WebSocket upgrade at `/api/v1/collaboration` on the existing API listener, using exact Origin validation, the existing session cookie and subprotocol `syncharbor.collaboration.v1`. A socket accepts one document join and bounded binary frames. See the [versioned protocol table](SYNCHRONIZATION.md#phase-5b-temporary-network-protocol) for direction, payloads and close codes. Temporary state delivery carries no durable operation receipt or committed watermark.

Phase 5A keeps the P4 resource API intact. The editor uses the returned document generation and the current grant revision to scope a disposable in-memory body. Resource metadata continues to omit content, and PATCH rejects additional body fields. Binary join and update contracts remain future P5 checkpoints.

## Implemented resource contract · P4

All resource routes are relative to `/api/v1`. W abbreviates `/workspaces/{workspaceId}`. Operations use the Phase 3 session, CSRF and Origin rules. Requests accept exactly the listed string fields. An empty parentId designates the root. Rename/move supply the complete name and parentId plus decimal revision. UUIDs remain stable. No query parameters are accepted. ResourceView returns id, workspaceId, kind, parentId, name (the document title or folder label), creatorId, modifierId, createdAt, updatedAt, revision, archivedAt, archivedById and generation (null for folder). ResourceTree returns folders and documents arrays. All times are ISO UTC.

| Method and route | Input | Authorization | Result |
| --- | --- | --- | --- |
| GET W/tree | Empty | Active member | 200 ResourceTree of active metadata |
| GET W/folders | Empty | Active member | 200 ResourceView array of active folders |
| GET W/documents | Empty | Active member | 200 ResourceView array of active documents |
| GET W/folders/{id}, W/documents/{id} | Empty | Active member | 200 active ResourceView |
| POST W/folders, W/documents | {name, parentId} | Owner, Administrator, Editor | 201 ResourceView; document creates generation 1 |
| PATCH W/folders/{id}, W/documents/{id} | {name, parentId, revision} | Owner, Administrator, Editor | 200 ResourceView; rename and/or move |
| DELETE W/folders/{id}, W/documents/{id} | {revision} | Owner, Administrator, Editor | 200 archived ResourceView |
| POST W/folders/{id}/archive, W/documents/{id}/archive | {revision} | Owner, Administrator, Editor | 201 archived ResourceView |
| GET W/trash | Empty | Owner, Administrator, Editor | 200 ResourceTree of archived metadata |
| POST W/folders/{id}/recover, W/documents/{id}/recover | {revision} | Owner, Administrator, Editor | 201 recovered ResourceView; document advances generation |

List responses are bounded by creation limits of 500 folders and 2,000 documents per workspace and sort by label then UUID. The shared list is the active workspace documents filtered by creator in the UI. Breadcrumbs are derived from the authorized hierarchy. Stale revisions, nonempty folder removal, invalid destination state, cycles, depth and resource limit conflicts return 409. Invalid field shape or malformed parent ID returns 422. Missing, archived or foreign resource retrieval returns 404. Unauthorized role actions return 403. Creation uses the existing per-account workspace throttle (429, Retry-After). No body editing, history, automatic mutation retry, or hard deletion endpoint exists.

## Implemented workspace contract · P3

All routes are relative to `/api/v1`. W abbreviates `/workspaces/{workspaceId}`. A valid live session is required throughout. Every unsafe method, including invitation preview, requires same-origin CSRF proof. The UI also supplies X-Session-Id. UUIDs identify resources. Server-side membership and target policies grant access. Requests accept the named string fields only, with no query parameters. An empty action sends no body. A revision is the decimal string corresponding to a returned integer revision.

| Method and route | Input | Authorization | Success and transaction |
| --- | --- | --- | --- |
| GET /workspaces | Empty | Authenticated | 200 WorkspaceView array, scoped to active memberships plus own archived shells. One scoped list read under the session fence. |
| POST /workspaces | {name} | Authenticated | 201 WorkspaceView. Workspace, Owner membership and two events commit together. |
| GET W | Empty | Active member, or archived Owner | 200 WorkspaceView after live membership check under workspace lock. |
| PATCH W | {name, revision} | Owner or Administrator | 200 WorkspaceView, workspace revision increment and rename event. |
| POST W/archive | Empty | Owner, active space | 204, archive and increment active grant revisions, revoke pending invitations, write events atomically. |
| POST W/reopen | Empty | Owner, archived space | 204, reopen and increment workspace revision with event. |
| GET W/members | Empty | Active member | 200 MemberView array scoped to W. |
| PATCH W/members/{accountId} | {role, revision} | Owner or Administrator within target-role matrix | 204, increment target grant revision and record event, revoke invitations beyond new authority. |
| DELETE W/members/{accountId} | {revision} | Owner or Administrator within target-role matrix | 204, soft removal and revision fence, revoke issued invitations, record events. |
| POST W/leave | Empty | Active non-Owner member | 204, same soft removal of current grant. |
| POST W/transfer | {accountId, revision, currentPassword} | Owner with correct password, active successor | 204, atomic swap to Administrator and Owner, increment both revisions and record event. |
| GET W/invitations | Empty | Owner or Administrator | 200 InvitationView array, only live pending invitations within caller's role ceiling. |
| POST W/invitations | {role} | Owner or Administrator within target-role matrix | 201 InvitationView plus one-time token. Digest, 24-hour expiry and event commit together. |
| DELETE W/invitations/{id} | Empty | Owner or Administrator within target-role matrix | 204, revoke pending invitation with event. |
| POST /invitations/preview | {token} | Authenticated eligible nonmember with valid bearer link | 200 InvitationPreview. Checks current issuer and workspace, leaves invitation pending. |
| POST /invitations/accept | {token} | Authenticated eligible nonmember with valid bearer link | 200 WorkspaceView, consume invitation, create or reactivate membership and commit both events. |

[Shared response types](../packages/contracts/index.ts) define WorkspaceView (id, name, integer revision, role, nullable archivedAt, integer grantRevision), MemberView (accountId, displayName, role, revision), InvitationView (id, role, expiresAt), and InvitationPreview (name, role). Token appears only in the successful creation response. UTC timestamps use ISO strings. Allowed workspace names follow the existing name validation, 1–64 NFC code points. An invited or changed role is administrator, editor or viewer within the caller's ceiling. Transfer is the only way to confer ownership after creation.

Common errors are 401 (session invalid), 403 (authenticated action or CSRF denied), 404 (missing, cross-tenant, removed or unavailable invitation), 409 (stale revision, duplicate active membership or conflicting lifecycle), 422 (invalid fields), 429 (creation, redemption or reauthentication throttled), 500/503 (safe failure). Every response uses no-store and correlation ID. The workspace lock serializes reads and writes with membership changes. The Phase 3 API returns arrays for the local synthetic workload and the UI never automatically retries mutations. General pagination and command receipts in the proposed conventions below remain future hardening. Reconcile a lost create response with the personal list. Revoke and reissue a lost invitation instead of trying to retrieve its raw capability.

## Implemented identity contract · P2

All routes below are relative to `/api/v1`. Use same-origin requests with cookies, no query parameters, no-store responses and a server-generated X-Request-Id. Bodies are JSON objects with exactly the listed properties. Empty actions have no body. Every unsafe method requires the configured Origin and X-CSRF-Token. Registration and login use the challenge token. Authenticated commands use the token from GET /me. The UI sends X-Session-Id on account-dependent requests as an additional stale-tab check. This public row ID never authenticates a caller.

| Method and path | Credentials and input | Success |
| --- | --- | --- |
| GET /auth/csrf | Public, empty | 200 {csrf: string}, ten-minute HttpOnly challenge cookie |
| POST /auth/register | Challenge, {email, displayName, password} | 201 {registered: true}, Location /api/v1/me. Sign in separately. |
| POST /auth/login | Challenge, {email, password} | 204, new session cookie and cleared challenge |
| GET /me | Session, empty | 200 AccountView with quoted revision ETag |
| PATCH /me | Session, matching If-Match, {displayName, theme} | 204. Read /me again for the next revision. |
| POST /me/password | Session, {currentPassword, newPassword} | 204 after inline confirmation, replacement cookie and all prior sessions revoked |
| GET /me/sessions | Session, empty | 200 SessionView array, newest first |
| DELETE /me/sessions/{id} | Session, own active UUIDv4, empty | 204. Clears cookie for current session. Other accounts and unknown IDs return 404. |
| POST /auth/logout | Session, empty | 204 after revocation and cookie expiry |

[Shared types](../packages/contracts/index.ts) describe AccountView with UUID strings id and sessionId, email, displayName, theme, integer revision, csrf, expiresAt and idleUntil. SessionView contains id, boolean current, issuedAt, activeAt and expiresAt. Times are UTC ISO strings. No password, hash, digest, device fingerprint or raw session cookie appears in JSON. Profile changes require both fields. Allowed themes are system, light and dark. Display names are normalized to NFC and trimmed to 1–64 code points, excluding control characters and invisible-only names. Email identifiers use validated ASCII, trimmed and lowercased, up to 254 characters. New passwords follow [security](SECURITY.md).

Errors are {code, message, requestId}, all strings. Malformed JSON gives 400 BAD_REQUEST, missing or invalid session or login 401 AUTH_REQUIRED, disallowed origin, CSRF or failed password confirmation 403 DENIED, unavailable target 404 NOT_FOUND, unavailable registration 409 CONFLICT, stale profile 412 STALE, oversize 413 TOO_LARGE, invalid fields 422 INVALID_FIELDS, missing revision 428 PRECONDITION and rate or capacity limit 429 THROTTLED with Retry-After seconds. Unexpected errors give 500 INTERNAL and recognized availability failures 503 UNAVAILABLE. No automatic command retry. After uncertain results verify state first. The proposed standalone reauthentication endpoint below is deferred. Password changes reauthenticate within that command.

**Phase 1 implements two GET routes.** Under /api/v1/health, /live returns 200 with status live. /ready returns 200 with status ready after a successful SELECT 1, or 503 UNAVAILABLE. Only the optional format=json query is accepted. Both return no-store and X-Request-Id. Errors include code, message and requestId. Bad JSON, oversized JSON and invalid query fields return 400, 413 and 422 respectively. Local HTTP uses 127.0.0.1 and ports 4317 (web proxy) and 4318 (API).

The remaining contracts are proposals. Same-origin HTTPS under **/api/v1** and WSS at **/sync/v1**. Opaque identifiers stay in transport and routing, never in human labels or error copy. W below abbreviates **/workspaces/{workspaceId}** and D means **W/documents/{documentId}**. Always verify parentage and [action policy](AUTHORIZATION.md).

## REST conventions

- JSON UTF-8 with allowlisted fields and bounded strings. Server-derived actor and tenant scope. ISO 8601 UTC instants, calendar dates for due dates. A successful create returns 201 and Location, ordinary reads 200, successful empty actions 204. Sensitive responses use no-store.
- Collections return items and an opaque next cursor; stable order by a declared key and ID, 25 default, 100 maximum. Apply authorization and filters before pagination and counts. Reject cursors for different scopes or filters.
- Cookie sessions, Origin and CSRF header for unsafe methods. GET never consumes an invitation or mutates domain state. Send credentials and invite secrets only in protected request bodies or cookies. See [security](SECURITY.md).
- Return ETag for mutable resources. Require If-Match on revision-sensitive changes including moves, role changes and lifecycle transitions. Missing precondition 428; stale revision 412 with a refresh action when authorized. Restore additionally compares expected generation and head sequence under lock.
- Require client-generated Idempotency-Key for retryable creates, moves and restore. Keep scoped command receipts (actor, route, scope, key, request digest, non-secret result reference and expiry) in the same transaction for 24 h. On retry reauthorize before returning the original permitted result; changed payload is 409. Do not store or replay invite secrets or session cookies; on a lost invite response cancel and reissue. A key past expiry requires reconciling current state before a new command. Sync receipts have separate, longer retention.
- Errors carry a stable code, safe message, correlation ID, optional field errors and retry hint. Use 400 malformed, 401 sign-in required, 403 known action denied, 404 unknown or inaccessible target, 409 lifecycle/domain conflict, 413 size, 422 invalid fields, 429 throttled with Retry-After and 503 transient outage. Never leak tenant existence to a stranger.

## Endpoint inventory

| Capability | Representative routes relative to prefix | Contract detail |
| --- | --- | --- |
| Identity | GET /auth/csrf, POST /auth/register, /auth/login, /auth/logout, /auth/reauth | Pre-auth binding, rotated cookie, safe account summary; recent confirmation bound to session |
| Account | GET/PATCH /me, POST /me/password, GET /me/sessions, DELETE /me/sessions/{id} | Only own profile, preferences and redacted device list |
| Offline revalidation | POST /me/offline-access | Check only the caller's previously recorded grant and revision. Return current eligibility, frozen, prior grant ended or unknown, with no foreign labels or content. A removed and re-added member must retire the former grant. |
| Spaces | GET/POST /workspaces, GET/PATCH W, POST W/archive, W/reopen, W/transfer, W/leave | Create with owner; owner-only archived listing via filter; transfer names active successor |
| Access | GET W/members, PATCH/DELETE W/members/{id}, GET/POST W/invitations, DELETE W/invitations/{id}, POST /invitations/preview, /invitations/accept | Server checks target role; secret once; preview never redeems |
| Tree | GET W/tree, POST W/folders, PATCH/DELETE W/folders/{id}, POST W/documents, GET/PATCH D | Bounded child pages by parent; metadata only, move via parent and revision; no body PATCH |
| Sharing and Trash | GET /me/shared-documents, GET W/trash, POST D/archive, D/recover | Shared lists active team documents created by others; recover seeds a new generation |
| History | GET/POST D/versions, GET D/versions/{id}, POST D/restore | Save current accepted head; read-only preview; restore requires version ID, expected generation and head, confirmation and key |
| Discussion | GET/POST D/threads, PATCH D/threads/{id}, POST D/threads/{id}/comments | Relative anchors carry generation. Validate mention account IDs against current membership. |
| Inbox | GET /me/notifications, PATCH /me/notifications/{id} | Recipient-only, idempotent read flag. Refresh on focus, reconnect and bounded polling. |
| Boards | GET/POST W/boards, GET W/boards/{id}, POST W/boards/{id}/lanes, POST W/boards/{id}/cards, PATCH W/cards/{id}, POST W/boards/{id}/moves | Move names card, target lane and optional before-card; require board order revision. Return canonical order. |
| Discovery | POST /workspaces/search, POST W/search, GET W/activity, GET W/audit | Search body holds bounded query, cursor and filters to avoid logging private text in URLs. Audit requires management role. |
| Export | GET D/export?format=markdown or text | Pin an authorized committed head and return safe attachment disposition. Exclude pending edits, comments and hidden metadata. |
| Conditional files | POST D/attachments, GET/DELETE D/attachments/{id} | Absent unless F28 approved; authorize every operation, only ready bytes downloadable, restrict deletion to managers or authorized uploader with edit rights. |

## WebSocket application protocol

Use native binary WebSocket transport, not Socket.IO framing. Plan a small versioned provider with a bounded header (type, protocol version, request ID, document, generation, schema and applicable fields) plus raw update bytes. Define exact lengths, encoding, test vectors and supported versions in P5. A dedicated parser must enforce size and authorization before expensive processing. Do not assume Nest's default message envelope understands Yjs updates.

| Direction | Message | Meaning |
| --- | --- | --- |
| Client → server | JOIN | Document, known generation, grant revision, schema, contiguous cursor and committed-state vector if available. New devices may have no baseline. |
| Server → client | BASE / DELTA / READY | Authorized checkpoint or missing state, generation, grant revision, role capabilities and captured head. READY closes initial catch-up through that watermark. |
| Client → server | UPDATE | Stable operation ID, current grant revision, generation, schema and immutable binary update. No caller-selected actor. |
| Server → sender | ACK | Operation ID, generation and committed sequence. Identical authorized retry returns original receipt. Never acknowledge presence as a save. |
| Server → peers | APPLIED / HEAD | Accepted bytes with sequence and operation ID, or current head for gap detection. Validate current read access before sending. |
| Both | AWARENESS / HEARTBEAT / LEAVE | Bounded selection, presence and liveness. Bind identity and client slot on server; clear on leave or timeout. |
| Server → client | ACCESS_CHANGED / GENERATION_CHANGED / ERROR | Stop affected stream, reconcile rights, rejoin or surface safe failure. No protected bytes on denial. |

**Initial limits to test:** 64 KiB UPDATE payload plus at most 4 KiB header, 2 KiB presence at 10/s, 20 updates/s per connection with controlled batching, five sockets per session, 32 clients per room and 2 MiB queued outbound per socket. Chunk larger server baselines into bounded frames with total length, transfer ID, index and integrity check; only apply a complete validated transfer. Bound assembled state to 1 MiB and discard interrupted transfers. Split large local transactions at supported editor boundaries or reject before claiming save. Rejoin rather than buffer without bounds.

**Recovery categories:** NEED_BASE or a gap → request missing state; transient overload → jittered retry, preserving IDs; AUTH_REQUIRED → lock and sign in; ACCESS_CHANGED → pause and reauthorize, purge only on confirmed removal; ARCHIVED → freeze; GENERATION_CHANGED → separate draft review; UNSUPPORTED_SCHEMA or LIMIT_EXCEEDED → block and explain. No loops on permanent denial. [Synchronization](SYNCHRONIZATION.md) defines the authoritative state machine.

**Example race:** an owner previews version 4 at generation 2, head 91. A peer commits head 92. Restore with expected head 91 returns 409 HEAD_CHANGED and no new generation. After reviewing head 92 and confirming again with a new key, success returns generation 3, head 0. Retrying that successful command must not create generation 4.
