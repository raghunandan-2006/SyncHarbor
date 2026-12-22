# Security design and residual risk

**P5B WebSocket security.** The exact configured browser Origin, versioned subprotocol, existing HttpOnly session cookie and live PostgreSQL session are mandatory at upgrade. URLs carry no credentials and query strings are refused. HTTP unsafe methods still require their existing CSRF token. Browsers cannot add an arbitrary CSRF header to a WebSocket handshake, so exact Origin validation and the same session-bound join and per-message checks protect this separate entry point against cross-site WebSocket hijacking. For HTTPS configuration, TLS must terminate at the local trusted proxy with an overwritten `X-Forwarded-Proto: https`, or directly on the transport. Keep the API loopback-only. Deployment and production TLS verification remain future work.

The bounded gateway caps handshakes, clients, rooms, frames, queues, pending bytes and egress buffering. It disables WebSocket compression. Yjs candidates are isolated, inspected for allowed shared structures and resulting supported body, and discarded on invalid or excessive content. Version 13.6.33 exposes pending structs and pending deletion ranges. Both are checked. Decoding is synchronous within bounded byte, history and structural limits. This remains a local resource envelope, with hostile-workload and capacity testing required before a public service. Logs contain bounded event and rejection categories without credentials or body data. See [Phase 5B limits and evidence](PHASE_5B.md).

## Phase 5A rich-text boundary · historical

The shared Tiptap schema permits paragraphs, heading levels 2–4, semantic emphasis, supported lists and tasks, hard breaks, quotes, code blocks and HTTP(S) links. Other node/mark types are unavailable. The editor validates structured content, allowed attributes, 250,000 ProseMirror content units, 5,000 nodes and depth 16 before accepting local transactions. Links require an absolute HTTP or HTTPS URL up to 2,048 characters without credentials, whitespace or control characters. External links carry noopener, noreferrer and nofollow. Pasted HTML is parsed in an inert template, active/embedded elements are discarded, attributes are allowlisted, and ProseMirror admits supported structure. Clipboard HTML and text are limited to one million code units before parsing, and file paste/drop is refused. No raw HTML rendering is used. The limits are a local usability and XSS boundary. P5B must independently bound and validate binary updates, schema, resulting state and dependencies on an isolated server replica, rechecking live authorization and generation for mutation and delivery. Local read-only affordances provide no server mutation authority.

Phase 4 reuses verified session, Origin and CSRF guards, exact JSON-field validation, redacted correlation logs and live workspace grants. Resource creation has a per-account throttle and bounded collection capacity. Mutation events contain actor, workspace, action kind, target UUID and request ID, and commit inside the same transaction. Runtime can select and insert resource metadata and modify lifecycle, labels and parent columns, but cannot update identity/workspace/creator fields, modify generation history or delete any resources. The migration login owns schema changes. The API does not expose arbitrary event reads. See [Phase 4 evidence](PHASE_4.md).

## Phase 3 workspace controls

All workspace requests derive account identity from the existing session guard. Scoped database queries and a transaction fence authorize access on current grants. The same target-role policy governs invitation creation, revocation, role changes and removal. Owner transfer requires the current password and repeats the credential revision check inside the transaction. PostgreSQL unique, foreign-key and deferred owner constraints reject inconsistent state. RLS is deferred, so a compromised runtime database credential can read the tables it has SELECT privileges on. The runtime cannot read or modify WorkspaceEvent rows beyond permitted inserts.

The approved invitations are bearer capabilities. A 256-bit random token is returned once, and only its SHA-256 digest is persisted. The issuer's current authority, active workspace, expiry, revocation, existing membership and single-use condition are validated under the workspace lock. Removal invalidates issued links. Role changes invalidate links beyond the issuer's continuing authority. Archive revokes pending links. Expiration is 24 hours and tokens never appear in application logs or event records. A revoked invitation or invalid token returns a generic unavailable response. Named, verified recipient binding is a distinct deferred capability under the original authorization design.

Local sharing uses a fragment link copied directly between trusted synthetic browser profiles. A client removes the fragment as soon as it enters the invite route and keeps the capability in memory while signing in and confirming acceptance. Use explicit confirmation, avoid referrers, screenshots, chat exports and persistent browser storage, and discard the capability when used or abandoned. A forwarded link can be accepted by another eligible authenticated account. The frontend does not send an email.

Session, invitation and create throttles are process-local and bounded. Authorization denials produce only status, method and request correlation metadata. Membership transitions and successful invitation actions write workspace events in the business transaction. The server enforces revocation on subsequent access using the current grant. Browser cache invalidation, 10-second online polling and focus refresh eventually retire stale affordances. Data already disclosed to an authorized browser cannot be recalled.

## Phase 2 threat model and limits

The implemented boundary is one trusted local machine with synthetic accounts, loopback HTTP, one Nest process and two isolated PostgreSQL clusters. Keep other local servers and browser extensions trusted. Cookies are host-scoped across ports. Test and development use distinct names. These controls do not defend against a malicious machine owner, same-origin script execution, an active stolen cookie before revocation or a compromised database administrator. A deployment needs verified TLS, proxy configuration and new secret handling.

- Credentials use [Node 24 asynchronous Argon2id](https://nodejs.org/docs/latest-v24.x/api/crypto.html#cryptoargon2algorithm-parameters-callback), 65,536 KiB, three passes, one lane, random 16-byte salts and a 32-byte result. This exceeds the [OWASP baseline](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). Two simultaneous jobs bound working memory near 128 MiB plus overhead. Further jobs get 429. Comparison uses timingSafeEqual. Unknown users still incur a full derivation. There is one supported encoding, with no legacy hashes. Introduce dual reading and successful-login rehash before changing cost.
- Passwords preserve spaces, case and Unicode, with 15–128 code points. A limited offline pattern list rejects common, repetitive and account-related choices. No comprehensive breach corpus has been approved or installed. Duplicate registration returns 409 and can disclose registration availability. Login stays generic. Email is an unverified identifier. No recovery or external email pipeline exists.
- The [session guard](../apps/api/src/security.ts) checks a 256-bit random cookie through its SHA-256 digest. Issuance replaces a presented live session, and password change revokes all prior sessions atomically. Access ends after 30 minutes without a protected command or 12 hours absolute. Passive GET requests never extend expiry. Revoked and expired rows remain for review, with future retention work needed. [Cookie attributes](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) include HttpOnly, SameSite=Lax, host-only and Path=/. An explicit HTTPS origin sets Secure, the __Host- prefix and HSTS. Loopback HTTP is for this private local demonstration only. No proxy forwarding headers are trusted.
- The [CSRF design](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) requires an exact Origin and custom header on unsafe routes. Pre-auth uses a ten-minute timestamped random HttpOnly challenge with a process-keyed HMAC bound to the current cookie. Restart invalidates pre-auth challenges. GET /me returns a separate domain-separated session token derivative, whose digest is checked on writes. No browser token persistence. Credentialed CORS allows one origin, explicitly listed methods and headers. HTTP validation refuses additional action fields and limits JSON to 16 KiB. Parameterized queries and scoped ownership checks protect direct IDs.
- Process-local 15-minute counters use keyed identifiers. Login and change allow five reservations per identity/source pair with delays after the third and fourth, 15 per identity and 120 combined per source. Success clears the identity and pair. Registration has five per pair, 15 per address and 24 per source. Limits apply after basic shape validation. The single loopback proxy shares the source budget. The 4,096-entry map fails closed when full. Restart clears these controls. Revisit trusted client addresses and distributed limits before hosting.
- SecurityEvent writes accompany successful mutations in the transaction. Login and password confirmation failures record a minimal failure. Other denials and throttling emit only correlation ID, outcome and status. Never record request bodies, cookie values, SQL parameters, credential material or raw IP history. Role-level PostgreSQL error settings reduce accidental detail. The local owner can still access sensitive files and rows. Host-level credential isolation and retention are outside this demo.
- Client verification runs on entry, focus, periodic checks and tab messages. Account data is memory-only. Network uncertainty locks account views when detected. A disconnected tab cannot learn a remote revocation immediately. Explicit sign-out requires server confirmation. After connectivity failure verify and sign out again. Persistent offline sign-out markers and document purge are future offline work.

Later socket, invitation, email-independent and device-copy plans below remain proposals.

Protect credentials, session tokens, invitation capabilities, private content, collaborator identity and the integrity of accepted history. Trust the application and database only within their separate privileges. Browsers, socket payloads, pasted content, file metadata, offline storage and imported state are untrusted. Synthetic data reduces impact, not the enforcement standard.

## Phase 1 boundary

The [P1 report](PHASE_1.md) covers the original health API and outage check. At that checkpoint the local bootstrap roles served health probes. P2 replaced that runtime arrangement. The original design below also includes later socket and offline controls.

## 4. Authentication sequence

```mermaid
sequenceDiagram
  participant U as Browser
  participant A as Identity API
  participant D as PostgreSQL
  participant W as Socket gateway
  U->>A: Request pre-auth CSRF binding
  A-->>U: Short-lived challenge and cookie
  U->>A: Register or log in over TLS with origin and challenge
  A->>A: Validate, throttle and hash or verify password
  A->>D: Create unique account or verify existing account state
  alt Invalid credentials or throttled
    A-->>U: Generic failure or retry delay
  else Success
    A->>D: Rotate session and store token digest with expiry
    A-->>U: Secure HttpOnly session cookie and CSRF token
    U->>W: Same-origin WSS upgrade with cookie
    W->>D: Validate active session after origin check
    W-->>U: Require authenticated join before private data
    U->>A: Logout with CSRF protection
    A->>D: Revoke session
    A->>W: Close affected sockets and clear subscriptions
    A-->>U: Expire cookie and instruct device purge
  end
```

For login, first fetch the candidate password hash by normalized email, or a dummy hash for unknown users. Verify outside the lock, then recheck account state and unchanged credential revision when creating the session. Registration and login are distinct commands; registration never replaces an existing password. Do not infer verified email ownership. Never send real email in the synthetic demo.

## Identity defaults to validate

- Passwords: 15–128 characters, support spaces, paste, password managers and Unicode, no silent truncation. Reject common compromised choices using an approved offline list. Use vetted Argon2id with unique salts, at least 19 MiB, two iterations, parallelism one; benchmark and raise cost as practical. Bound concurrent hashing work and rehash on login when parameters change.
- Generate opaque 256-bit random session and invite tokens using platform cryptographic randomness. Store only digests, never raw credentials. Prefer a host-only **__Host-** session cookie with Secure, HttpOnly, SameSite=Lax, Path=/ and no Domain. No tokens in browser storage, socket URLs, logs or analytics. Use local secure contexts for development; no insecure deployed fallback.
- Proposed sessions: 30-minute inactivity and 12-hour absolute expiry, server enforced. Do not count passive heartbeat traffic as activity. Rotate on login and sensitive identity changes. Require recent password confirmation for password change and ownership transfer. Revoke other sessions after password change and close expired or revoked sockets. Offline eligibility is a separate, limited device policy.
- Validate explicit Origin on unsafe requests, use a session-bound synchronizer CSRF token including a pre-auth binding for login/registration, and refuse cross-site WebSocket upgrades before room access. No wildcard credentialed CORS. Rate limit by account and source, initially five failed logins per 15 minutes per account/source pair with broader IP and registration caps; use generic responses, retry hints and progressive delays, not permanent lockout.
- Invitations expire after 24 hours. Return the secret once; use a URL fragment, strip it from history immediately, keep it only in memory until explicit POST, and suppress referrers and third-party resources. If lost, issue a new invite. A forwarded link is a real capability; named, email-verified delivery is deferred.

## Threats and controls

| Threat | Prevention and failure behavior | Required evidence |
| --- | --- | --- |
| Broken tenant isolation or forged role | Scoped joins, centralized action checks, write fences and deny-by-default responses across all transports | Negative matrix, including archived objects, subscriptions and snippets |
| Stored script injection or malicious rich text | Allowlist editor schema, node counts, depth, marks and URL protocols. Sanitize paste and render through typed nodes, not raw HTML. Escape names, comments, search and Markdown; block script URLs and remote embeds. | Malicious paste, link, mention, preview and export fixtures |
| Socket abuse, replay and slow peers | Authenticate upgrade, check per frame and delivery, bound payloads before decoding, limit connections, awareness rate, CPU and queues; disconnect and resync under pressure | Repeated, malformed, oversized and backpressured traffic with no unauthorized side effect |
| SQL injection and mass assignment | DTO allowlists and bounded input, parameterized Prisma/SQL, allowlisted sort keys, reject unknown privilege fields | Unexpected fields and forged foreign-key tests |
| Client cache disclosure | Explicit trusted-device consent, scoped journal, no private HTTP cache, lock on session uncertainty, purge on confirmed loss | Switch-account, shared-tab, expiry, purge and offline reload tests |
| Infrastructure or supply-chain leak | Runtime secrets only, separate migration and runtime roles, minimal CI permissions, reviewed lockfile and pinned actions, dependency and secret checks | Inspect built assets, logs, traces and workflow permissions |
| Unsafe attachment or storage bill | Keep F28 disabled unless all controls below pass | Evidence for denial, scan, quota and deletion cases before activation |

Use TLS, restrictive same-origin CSP including explicit socket origin, frame-ancestors none, nosniff, no-referrer, private responses marked no-store and HSTS on a verified HTTPS host. Test CSP against editor styling without allowing arbitrary scripts. Do not fetch arbitrary user URLs. Limit error detail; correlate via random request IDs, never stack traces in the UI. Log authentication outcomes, authorization denials, policy changes, rate limits and operational counts without raw IP histories, passwords, invite links, cookies, content, updates or selections.

## Device data and sign-out

On opt-in explain that anyone controlling the browser profile may read cached documents. IndexedDB is not a secure vault; a same-origin script or a hostile device can bypass local controls. Remote revocation cannot erase an offline copy. Default to no private cache, especially on shared machines. No claim of end-to-end encryption.

On explicit logout or account switch, show outstanding work and offer **sync first**, **cancel**, or **discard local work and sign out**. Immediately lock all tabs once confirmed, revoke the online session, expire the cookie, clear in-memory stores, local journals and private metadata for that identity and verify purge. Block access during failed cleanup and provide retry. Offline, local sign-out locks and purges on confirmation; keep a non-secret sign-out marker, block automatic reopening and revoke the old cookie session before any later authenticated action. Explain that server revocation is pending until contact or expiry. Session timeout alone locks rather than discards unacknowledged work.

## Conditional files and incident handling

If considered, accept only a small allowlist (initially PNG/JPEG), verified signatures and safe decode/re-encode with pixel limits, malware checks, 2 MiB per file and a hard workspace budget. Quarantine before ready, use private random keys outside web roots, reauthorize downloads, force safe response headers, reconcile orphaned objects and purge on approved reset. No SVG, arbitrary HTML, executable formats or public bucket. If safe processing, quotas or private storage are unavailable at zero cost, defer F28.

On suspected exposure: stop affected access, revoke credentials/sessions, preserve redacted evidence, determine affected scope, rotate through the approved secret store, verify recovery and add a regression test before reopening. Do not publish incident data. See [authorization](AUTHORIZATION.md), [deployment](DEPLOYMENT.md) and [OWASP password guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
