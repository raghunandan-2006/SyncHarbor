# Authorization · deny by default

## Phase 5B collaboration access

The [shared workspace access helpers](../apps/api/src/workspace-access.ts) and [session verifier](../apps/api/src/security.ts) enforce the existing account-then-workspace lock order for socket joins, update and repair messages, state-vector responses and each protected delivery. Scope includes the verified cookie's session ID, active grant revision, workspace, resource, current generation, schema and lifecycle. A viewer can join and request a difference. A repair frame carrying Yjs updates requires edit permission. Role or grant changes close the old subscription, including removal followed by rejoining. Successful unsafe HTTP commands prompt a revalidation sweep, and a ten-second heartbeat checks idle subscriptions and expiry. Each protected operation independently enforces the revocation boundary under the database locks. Previously queued bytes may still arrive.

## Phase 5A editor access · historical

The existing protected resource detail and tree requests gate the temporary editor. Owner, Administrator and Editor see editing controls, while Viewer sees a read-only body. Active session, current grant revision and resource generation partition the editor lifetime. Failed verification, archive and revocation remove the view and release its replica. Cross-tab invalidation, focus refresh and online polling retain the existing access behavior. P5B must reuse the server action policy and lifecycle fence at each join, mutation and delivery, independently of frontend affordances.

## Phase 4 enforcement

The existing workspace-scoped transaction helper authorizes every resource endpoint before any resource query. Active Owner, Administrator, Editor and Viewer grants can read active folders, documents and hierarchy. Owners, Administrators and Editors can create, rename, move, archive, list Trash and recover. Viewers receive 403 for those actions. All ordinary access is denied for archived workspaces, including the Owner. Removed members and unrelated workspace/ID combinations receive 404. There is no per-document ACL or permanent-delete API. PostgreSQL constrains same-workspace parent links while live membership, lifecycle and descendant checks are enforced within the server transaction. Grant revocation and archive use the same ordered account/session and workspace fences.

## Phase 3 enforcement

[WorkspaceController](../apps/api/src/workspaces.ts) scopes the PostgreSQL workspace row lock by preliminary membership using both workspace and verified account IDs, then reads the current grant under the acquired lock. The regression suite verifies that a locked foreign workspace remains unavailable with 404. All ordinary workspace reads and writes call the shared policy and target checks. The archived shell accessible to a caller belongs to their own Owner grant. Mutations take the account/session fence before the workspace fence, recheck permissions, compare target revisions and write required events in the same transaction. Workspace lists use one query filtered by the caller's active memberships. A missing or inaccessible tenant returns 404. A known action denied by policy returns 403.

Invitations retain the approved bearer model. Explicit authenticated preview and redemption verify the digest, expiration, lifecycle and issuer's current authority. Redemption rejects existing active members. Ownership transfer rechecks the credential revision after password confirmation and swaps the active owner atomically. Membership removal is a soft transition, and a later rejoin increments its revision.

## Phase 2 identity enforcement

[SessionGuard](../apps/api/src/security.ts) authenticates a cookie against live enabled-account and session rows. [IdentityController](../apps/api/src/identity.ts) authorizes reads and writes from the verified principal. Profile fields are allowlisted, the password requires a current-password check, and session IDs are scoped to the caller. A foreign ID returns the same error as a missing one. Protected mutations recheck the session inside the transaction. PostgreSQL is authoritative.

[Policy](../apps/api/src/policy.ts) tests the four role ceilings for ordinary active-workspace operations with scoped, active grants and the role-target matrix. Missing membership denies access. Future callers must load the grant and lifecycle from PostgreSQL and apply the target-specific restrictions below.

Identity answers who holds a session; authorization decides what that account can do **now**. Scope is a workspace. There is no public document link, guest role, per-document override or privileged demo bypass. A viewer is a read-only collaborator, not a commenter.

## Action matrix

Administrator is shortened to Admin. A dash means deny. All actions require a valid session and an active grant unless an exception is explicitly stated.

| Action in an active workspace | Owner | Admin | Editor | Viewer |
| --- | --- | --- | --- | --- |
| Read active documents, folders, boards, threads, versions, member display names, activity and scoped search | Yes | Yes | Yes | Yes |
| Join a document and send bounded presence | Yes | Yes | Yes | Yes |
| Export active document text or Markdown | Yes | Yes | Yes | Yes |
| Create, rename, organize, edit content, make a version, archive or recover documents | Yes | Yes | Yes | — |
| Create and move tasks, comment, reply, mention, resolve or reopen threads | Yes | Yes | Yes | — |
| Restore an earlier version over the current document | Yes | Yes | — | — |
| Read restricted audit log, rename workspace | Yes | Yes | — | — |
| Invite, cancel invitations for, change roles of or remove editors and viewers | Yes | Yes | — | — |
| Appoint, invite, demote or remove administrators | Yes | — | — | — |
| Transfer ownership, archive or reopen workspace | Yes | — | — | — |
| Leave workspace voluntarily | After transfer | Yes | Yes | Yes |
| Conditional attachment upload / download | Both | Both | Both | Download |

An admin may only change a non-owner, non-admin **from and to** editor/viewer, never promote self, edit another administrator or issue an owner invitation. Owner transfer is a separate reauthenticated atomic swap with an active successor; previous owner becomes administrator. No last-owner removal. Editing one's own profile, preferences, sessions and inbox does not confer workspace rights. An authenticated account can create a workspace or redeem a valid invitation without prior membership.

## 8. Workspace authorization flow

```mermaid
flowchart TD
  Request["REST request, socket frame or protected delivery"] --> Session{"Valid current session?"}
  Session -->|No| Login["Require authentication"]
  Session -->|Yes| Bind["Resolve target through workspace-scoped query"]
  Bind --> Member{"Active membership and matching tenant?"}
  Member -->|No| Hide["Return unavailable without disclosing existence"]
  Member -->|Yes| State{"Lifecycle allows this action?"}
  State -->|No| Block["Deny or return safe state conflict"]
  State -->|Yes| Role{"Role, target and grant allow action?"}
  Role -->|No| Block
  Role -->|Yes| Kind{"Mutation?"}
  Kind -->|No| Read["Scope fields and recheck before delivery"]
  Kind -->|Yes| Lock["Lock and repeat policy with current rows"]
  Lock --> Match{"Still allowed and preconditions match?"}
  Match -->|No| Abort["Roll back and deny or request refresh"]
  Match -->|Yes| Commit["Commit change and required audit"]
  Commit --> Refresh["Invalidate affected subscriptions and caches"]
```

## Enforcement details

- **One policy vocabulary:** session principal, requested action, resolved resource, workspace state, current grant, target role, generation and revision. Derive these server-side. A path workspace ID must match the stored parent; never trust a client-supplied owner, author, role or nested foreign key.
- **Read isolation:** scope before pagination, counts, snippets and joins. Revalidate linked targets for mentions, activity, search, versions, exports and attachments. Member lists show display names and roles, not session data, email directories or invitation secrets. Personal inbox endpoints are recipient-only.
- **Lifecycle:** archived workspaces deny ordinary access even to owners. Only the owner may list their archived workspace shells and reopen them. Archive increments affected grant revisions, closes rooms and freezes offline replay even after reopening. Document Trash is visible to document managers only for minimal listing and recovery, not ordinary editing or export. Recovery and version restoration are distinct actions.
- **Invitations:** a random, single-use bearer link grants exactly the recorded role to the first eligible authenticated redeemer. It is not proof of email ownership. Display the destination and role before explicit acceptance. Check expiry, non-consumption, workspace status and issuer's continuing authority transactionally. Reject active members rather than changing their role. Rejoining increments grant revision. Never auto-redeem a link on GET.
- **Revocation:** bump grant revision on every material membership change; fence protected commits as in [database design](DATABASE_DESIGN.md). Serialize access transitions with protected room delivery, discard queued stale sends and recheck before dispatch. A completed revocation forbids later protected writes and newly authorized sends; previously transmitted bytes cannot be recalled. Do not depend solely on disconnect notifications.
- **Offline:** last known rights only control local affordances, not server rights. On reconnect recheck identity, grant, lifecycle and generation before any transfer. See [conflict policy](SYNCHRONIZATION.md). An untrusted device can retain previously disclosed bytes.
- **Evidence:** test every matrix cell via the real transport, including direct-ID substitution, stale subscriptions, hidden controls, revoked sessions, admin target restrictions and transfer races. Include denials that return no resource details.
