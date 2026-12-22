# Product design · the working harbor

## Phase 5B document collaboration

The authorized document route mounts a single [provider and editor](../apps/web/src/DocumentEditor.tsx) after receiving the initial server seed or existing room state. The provider has explicit connection and synchronization states, and the editor is writable only during active temporary collaboration with a writer grant. Viewers receive the same authorized content in a read-only view. During socket loss, editing pauses and the current in-memory body remains visible while reconnecting to the same room epoch. A confirmed access loss removes the editor. Temporary state loss or unavailability freezes the current draft and explains the risk. The status warns of room eviction or server restart, and the existing navigation warning protects local temporary input. Save indicators remain reserved for later persistence checkpoints. The existing toolbar, keyboard and themes continue to apply.

## Phase 5A document editor · historical

The real workspace route retains breadcrumbs, title, created and modified metadata, and document actions. The [rich-text editor](../apps/web/src/DocumentEditor.tsx) adds a wrapping named formatting toolbar, pressed/disabled states, Arrow/Home/End navigation, keyboard shortcuts, link dialog and readable body width. It uses the existing light/dark colors and visible focus. Viewers receive a labeled read-only surface. Loading and initialization errors have explicit feedback. Temporary-content status is visible above the body, changes to Unsaved after first edit, and warns that leaving, reloading or losing access discards edits. No presence or save confirmation is implied. The screenshots and browser evidence are recorded in [Phase 5A](PHASE_5A.md).

## Phase 4 document workspace

From an active workspace choose Documents. Stable hash routes use workspace UUID and folder/document UUID. The desktop workspace presents the existing space selector, nested disclosure navigation, breadcrumbs and a resource list with title and modification date. The document route shows creation and modification metadata and the Phase 5 editing boundary. The layout stacks at narrow widths, using existing appearance tokens and semantic controls. A context disclosure offers Rename, Move and Move to Trash, with modal confirmation and accessible form labels. Move choices disable known invalid destinations and include the reason. Creation disables New folder at depth eight. The recovery dialog previews the original folder or root fallback. Trash lists archived items and allows explicit recovery. Shared documents are those created by other workspace members.

Queries use account, session, workspace, grant revision and resource collection keys. The shared list and document detail use the same authorized member display-name query as team settings for creator and modifier attribution. Removed or unavailable member names receive a generic label. A switch unmounts the old workspace, aborts historical queries and resets tree expansion. Mutations wait for server confirmation, invalidate queries and post a workspace-change hint to other open tabs. Active workspace reads recheck on focus and periodically. Errors hide unverified resource data. Viewer controls omit mutations, and the server independently enforces all permissions.

## Phase 3 implementation

[Workspaces](../apps/web/src/Workspaces.tsx) use the shared identity visual system, native dialog and select controls, and the theme palette. The first-space prompt leads to creation with an Owner grant. A searchable selector shows real memberships and role labels, with a separate owner-only archived state. Selecting a workspace loads a live workspace shell, member list and permitted invitation list. The UI supports rename, role selection, invitation sharing, revocation, leave, removal, transfer, archive and reopen. Transfer asks for the password within its confirmation dialog.

The workspace and invitation routes verify the session before exposing any private information. Query keys include account ID, session ID, workspace ID and the grant revision for sensitive lists. Switching unmounts the previous workspace detail, aborts queries and discards in-memory invite links. Identity events, offline transitions and denied responses clear or hide inaccessible states. A recipient sees the invited workspace and role before explicit acceptance. Real team management stays separate from the synthetic document and board previews.

See [Phase 3](PHASE_3.md) for screen captures and automated accessibility evidence. Human visual and assistive technology acceptance remain review tasks.

## Phase 2 implementation

The lazy [identity screens](../apps/web/src/Identity.tsx) separate local accounts from the preview. Hash routes /register, /login and /account share theme tokens and the existing landscape. Persistent labels, autocomplete, password visibility, focused error summaries, retry countdowns and a narrow single-column layout support keyboard use. Profile and account theme are saved on the server. This device can select a local theme. No document storage exists. Sessions show only timestamps and the current-browser marker. No recovery link or email delivery is promised. The initial checking, network failure, denied and expired views withhold account details. See [screenshots and limits](PHASE_2.md).

**Design question:** can a writer on an unreliable connection tell which document is open, who can change it and where the last edit is safe, without interrupting their train of thought?

Use a quiet writing surface and a distinctive **status rail**: a thin vertical route through recent work, with small open circles for local drafts and filled checks for confirmed items. The same shape and plain-language status reappear beside the editor title. A compact **Return to work** strip pairs the last document with pending changes and the next assigned task. No nautical decoration, generic analytics tiles or imitation block-menu chrome.

## Phase 1 implementation

The [local review](PHASE_1.md) uses a sample Home route, a pinned return strip, recent documents and assigned tasks. The read-only document includes an expandable status rail with explicitly illustrative labels. The landscape uses deterministic local drawing. Browser network state and backend readiness appear separately in the header disclosure. The landing page links to the preview and names planned capabilities. Future controls below remain design targets.

## Visual system

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| Canvas / surface | #F3F6F5 / #FFFFFF | #101B21 / #17262D | Cool background, flat document surface |
| Primary ink / secondary ink | #142D37 / #425B63 | #EFF7F6 / #B2C9CA | Reading, labels and timestamps |
| Action / on-action | #00665E / #FFFFFF | #75E0C9 / #102523 | Primary button, selected destination and active links |
| Attention / error ink | #855000 / #A12839 | #FFD08A / #FFACB3 | Offline warning versus genuine risk of loss |
| Focus | #3059BF | #A7C7FF | Two-pixel outline with contrasting gap, never clipped |

**Phase 0 palette check:** relative-luminance calculations on the opaque hex values above give minimum ratios of 5.84:1 in light mode and 8.73:1 in dark mode for the six foreground colors (including focus) against canvas and surface. On-action text measures 6.86:1 and 10.12:1 respectively. These are design-token calculations, not a rendered accessibility audit. Verify actual states, including hover, disabled text, selection, overlays and focus.

Use a system sans stack, 16 px base, 14 px utility labels, 18 px/1.65 editor text, 28–36 px headings and tabular times. Constrain reading width to 68–74 characters. Use a 4 px spacing scale, 8–12 px radii, hairline dividers and elevation only for transient overlays. A restrained 120–180 ms transition may communicate movement; respect reduced motion and forced colors. Differentiate collaborators by name, caret shape and color.

## Layout and navigation

Desktop uses a 248 px collapsible navigation rail, flexible writing column and optional 320 px context panel for **one** of comments, history or details. The title, breadcrumb, collaborators and save status remain visible when typing. Toolbar groups use labeled controls and roving focus. Do not shift text as presence changes. Keep primary writing free of promotional UI.

| Surface | Primary path and hierarchy | Empty, restricted or failure state |
| --- | --- | --- |
| Public landing | Original two-writer illustration made from the product UI, headline “Keep writing when the connection drops”, short offline explanation, sign in and create account | Clearly label synthetic demo limits; never imply a hosted service exists before release |
| Registration and login | Single-column forms with persistent labels, password reveal, keyboard submit, autocomplete and inline help | Focus error summary; generic credential failure, throttle countdown and retry. No dead recovery link. |
| Workspace selection | Searchable personal list, role label, last opened space, create or redeem invitation | First space prompt, expired invite explanation, owner-only archived list |
| Dashboard | Return to work strip, pending changes, recent team activity and assigned tasks | Guide the first document; offline view shows saved items only, not fabricated live activity |
| Document editor | Breadcrumb and editable title above restrained toolbar, status, collaborators, reading column and contextual discussion | Viewer toolbar replaced by Read only; offline title locked; errors never cover the insertion point |
| Folder navigation | Expandable tree, breadcrumbs, explicit Move dialog and Trash with recovery action | Empty folder action, invalid destination disabled with reason, restore destination preview |
| Shared documents | Team documents created by others, grouped by space with author, recency and availability | Explain workspace access; no implication of a public link or direct grant |
| Task board | Ordered lanes with counts, compact cards, assignee and due date; drag handle plus Move menu | Single-lane mobile view; announce successful changes or stale order and refocus card |
| Version history | Timeline with date, actor and reason beside read-only preview; compare to current; restore only for managers | State what will be preserved and who is affected. On head change refresh preview and reconfirm. |
| Notifications | Read/unread filters, mention context, jump to thread and mark read | Redact unavailable targets, preserve scroll and return focus |
| Members and permissions | Role descriptions, active members, pending links and scoped actions | Show why a protected owner cannot be removed. Confirm removals and ownership transfer. |
| User settings | Profile, theme, password, sessions and trusted-device storage usage | Show saved copies, outstanding work, expiry and consequences before device purge |

Search opens from the header, limited to accessible results with clear workspace context. The discussion panel can display detached threads with “Original passage no longer available”. A server export names the last synced version; if local changes remain, offer sync first or explicitly export the older confirmed copy. Hide unavailable conditional features entirely.

## Save language is a product contract

| Condition | Visible copy | Interaction |
| --- | --- | --- |
| Initial handshake | Connecting… | Do not show a blank editable replacement for a loading document |
| Uncommitted local buffer | Saving… | Keep input focus, warn on navigation if loss is possible |
| No network, eligible journal committed | Offline · Saved on this device | Show pending count and explain other people cannot see it yet |
| No network, no approved cache | Offline · Not saved | Retain existing buffer in memory, pause new writes and offer retry; never imply local durability |
| Retrying | Reconnecting… | Show last confirmation and Retry now without blocking eligible local edits |
| Pending delivery or gaps | Syncing changes… | Details show outstanding count, not implementation IDs |
| Confirmed contiguous head, nothing pending | Synced | Compact check and accessible timestamp |
| Storage failure | Not saved · Device storage is full | Persistent alert, stop input safely, retry or manage saved copies |
| Expiry or rights change | Sign in to continue / Access changed | Lock private content when required. No repeated denial toasts. |
| Restored elsewhere | A newer version replaced this document | Open current version; show separate draft comparison only when authorized |

A small status disclosure answers “Where is my work saved?” in one sentence. More severe states take precedence over network status. Announce meaningful transitions politely, not each keystroke. Use assertive alerts for possible loss. Never display UUIDs, stack traces, “CRDT”, protocol codes or server sequence numbers as user guidance.

## Responsive and accessible behavior

- Below 1024 px change the context panel to an overlay; below 768 px use a drawer, compact header, scrollable toolbar groups and full-screen context views. At 320 px preserve status and primary action. Respect virtual keyboard insets and safe areas. Keep touch targets near 44 px, never below 24 px without a WCAG exception.
- Provide skip links, semantic landmarks, heading order, named buttons and dialogs, focus trapping only in modal dialogs, focus restoration and predictable browser Back. Use arrow navigation in trees, Enter to open, Escape to dismiss, and an accessible, visible alternative to every drag.
- Ctrl/Cmd+K opens search when not needed by the editor; within the editor it inserts a link. Provide a visible header search button in both cases. Ctrl/Cmd+B or I toggles marks; Ctrl/Cmd+Z undoes local changes. Expose a help menu, avoid intercepting composition events, and test IME, screen readers and keyboard-only use.
- P1 reviews static states with synthetic names and varied title lengths. Each later phase captures narrow and wide layouts in both themes with loading, empty, error, denied and success states. [Quality targets](REQUIREMENTS.md) and [testing](TESTING_STRATEGY.md) apply before sign-off.
