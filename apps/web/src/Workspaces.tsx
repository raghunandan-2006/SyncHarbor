import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Users,
  Settings,
  Link2,
  Plus,
  ShieldCheck,
  ArrowRight,
} from "lucide-react";
import type {
  AccountView,
  WorkspaceView,
  WorkspaceRole,
  MemberView,
  InvitationView,
  InvitationPreview,
} from "@syncharbor/contracts";
import { api, Failure } from "./Identity";
import { Button, Link, Input, Select, Modal, Confirm } from "./ui";
import { Avatar } from "./pages";
import { clearInvitation, pendingInvitation } from "./invitation";
import "./workspaces.css";

const roleNames: Record<WorkspaceRole, string> = {
  owner: "Owner",
  administrator: "Administrator",
  editor: "Editor",
  viewer: "Viewer",
};
const prefix = (account: AccountView) => [
  "workspaces",
  account.id,
  account.sessionId,
];
const field = (form: HTMLFormElement, name: string) =>
  String(new FormData(form).get(name) ?? "");
const failure = (error: unknown) =>
  error instanceof Failure && error.status === 409
    ? "The workspace or membership changed. Refresh and try again."
    : error instanceof Failure && [403, 404].includes(error.status)
      ? "This action or resource is no longer available."
      : error instanceof Failure && error.status === 422
        ? "Check the supplied fields."
        : error instanceof Failure && error.status === 429
          ? "Too many attempts. Wait before retrying."
          : "Unable to confirm this action. Refresh before retrying.";
function canManage(actor: WorkspaceRole, target: WorkspaceRole) {
  return (
    target !== "owner" &&
    (actor === "owner" ||
      (actor === "administrator" &&
        (target === "editor" || target === "viewer")))
  );
}
function RoleOptions({ owner }: { owner: boolean }) {
  return (
    <>
      {(owner
        ? (["administrator", "editor", "viewer"] as const)
        : (["editor", "viewer"] as const)
      ).map((role) => (
        <option key={role} value={role}>
          {roleNames[role]}
        </option>
      ))}
    </>
  );
}
function useWorkspaceQuery<T>(
  account: AccountView,
  key: string[],
  path: string,
  enabled = true,
) {
  return useQuery({
    queryKey: [...prefix(account), ...key],
    queryFn: ({ signal }) => api<T>(path, "GET", { account, signal }),
    enabled,
    retry: false,
    gcTime: 0,
    refetchInterval: 10000,
    networkMode: "always",
    refetchOnMount: "always",
  });
}
function useActions(account: AccountView, expired: () => void) {
  const client = useQueryClient();
  const alive = useRef(true);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function run<T>(
    work: () => Promise<T>,
    done: (value: T) => void,
    text: string,
  ) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const value = await work();
      await client.invalidateQueries({ queryKey: prefix(account) });
      if (typeof BroadcastChannel !== "undefined") {
        const channel = new BroadcastChannel("syncharbor.workspaces");
        channel.postMessage("changed");
        channel.close();
      }
      if (alive.current) {
        done(value);
        setMessage(text);
      }
    } catch (e) {
      await client.invalidateQueries({ queryKey: prefix(account) });
      if (alive.current) {
        if (e instanceof Failure && e.status === 401) expired();
        else setError(failure(e));
      }
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return {
    busy,
    run,
    feedback: (
      <>
        <p role="alert" className="identity-error" hidden={!error}>
          {error}
        </p>
        <p role="status" className="identity-notice">
          {message}
        </p>
      </>
    ),
  };
}

export default function Workspaces({
  path,
  appearance,
  changeTheme,
}: {
  path: string;
  appearance: ReactNode;
  changeTheme: (theme: string) => void;
}) {
  const client = useQueryClient();
  const [account, setAccount] = useState<AccountView | null>(null);
  const [phase, setPhase] = useState("Checking session…");
  const epoch = useRef(0);
  const current = useRef<AccountView | null>(null);
  function clear(text: string) {
    epoch.current++;
    current.current = null;
    setAccount(null);
    client.removeQueries({ queryKey: ["workspaces"] });
    setPhase(text);
  }
  async function verify() {
    const version = ++epoch.current;
    try {
      const value = await api<AccountView>("me");
      if (version !== epoch.current) return;
      if (current.current && current.current.sessionId !== value.sessionId) {
        clear("Your session changed. Confirm your account to continue.");
        return;
      }
      if (!current.current) changeTheme(value.theme);
      current.current = value;
      setAccount(value);
    } catch (e) {
      if (version === epoch.current)
        clear(
          e instanceof Failure && e.status === 401
            ? "Sign in to open your workspaces."
            : "Unable to verify your session. Try again.",
        );
    }
  }
  useEffect(() => {
    void verify();
    const identity =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("syncharbor.identity")
        : null;
    const workspaces =
      typeof BroadcastChannel !== "undefined"
        ? new BroadcastChannel("syncharbor.workspaces")
        : null;
    if (identity)
      identity.onmessage = () => {
        clear("Checking session…");
        void verify();
      };
    if (workspaces)
      workspaces.onmessage = () =>
        void client.invalidateQueries({ queryKey: ["workspaces"] });
    const focus = () => void verify();
    const hide = () => clear("Checking session…");
    const offline = () =>
      clear("Connection unavailable. Your workspace details are hidden.");
    const timer = setInterval(focus, 15000);
    addEventListener("focus", focus);
    addEventListener("pageshow", focus);
    addEventListener("pagehide", hide);
    addEventListener("offline", offline);
    return () => {
      epoch.current++;
      clearInterval(timer);
      identity?.close();
      workspaces?.close();
      removeEventListener("focus", focus);
      removeEventListener("pageshow", focus);
      removeEventListener("pagehide", hide);
      removeEventListener("offline", offline);
      client.removeQueries({ queryKey: ["workspaces"] });
    };
  }, []);
  const expired = () => clear("Your session ended. Sign in to continue.");
  return (
    <div className="identity real-workspace">
      <div className="identity-bar">
        <Link className="brand" href="#/workspaces">
          <span className="mark" />
          SyncHarbor
        </Link>
        <Link href="#/home" className="more">
          Explore preview
        </Link>
        <Link href="#/account" className="more">
          My account
        </Link>
        {appearance}
      </div>
      {!account ? (
        <main className="account-main">
          <h1>My workspaces</h1>
          <p role="status">{phase}</p>
          <div className="workspace-actions">
            <Link className="button primary" href="#/login">
              Sign in
            </Link>
            <Link className="button" href="#/register">
              Create account
            </Link>
            <Button onClick={() => void verify()}>Retry</Button>
          </div>
        </main>
      ) : path === "invite" ? (
        <InvitationAcceptance
          key={account.sessionId}
          account={account}
          expired={expired}
        />
      ) : (
        <WorkspaceDashboard
          key={account.sessionId}
          account={account}
          expired={expired}
        />
      )}
    </div>
  );
}

function InvitationAcceptance({
  account,
  expired,
}: {
  account: AccountView;
  expired: () => void;
}) {
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [error, setError] = useState("");
  const { busy, run, feedback } = useActions(account, expired);
  useEffect(() => {
    const token = pendingInvitation();
    if (!token) {
      setError("Open a valid invitation link in this tab.");
      return;
    }
    const abort = new AbortController();
    void api<InvitationPreview>("invitations/preview", "POST", {
      account,
      body: { token },
      signal: abort.signal,
    })
      .then(setPreview)
      .catch((e) => {
        if (abort.signal.aborted) return;
        if (e instanceof Failure && e.status === 401) expired();
        else
          setError("This invitation is unavailable, expired, or already used.");
      });
    return () => abort.abort();
  }, [account.sessionId]);
  return (
    <main className="account-main">
      <section className="identity-panel invitation-card">
        <h1>Join a workspace</h1>
        {error ? (
          <p role="alert">{error}</p>
        ) : preview ? (
          <>
            <h2>
              <Building2 />
              {preview.name}
            </h2>
            <p>
              You have been invited to join as{" "}
              <strong>{roleNames[preview.role]}</strong>. You are signed in as{" "}
              {account.displayName}.
            </p>
            <Button
              className="primary"
              disabled={busy}
              onClick={() =>
                void run(
                  () =>
                    api<WorkspaceView>("invitations/accept", "POST", {
                      account,
                      body: { token: pendingInvitation() },
                    }),
                  () => {
                    clearInvitation();
                    location.hash = "/workspaces";
                  },
                  "Invitation accepted.",
                )
              }
            >
              Accept invitation <ArrowRight />
            </Button>
          </>
        ) : (
          <p role="status">Checking invitation…</p>
        )}
        {feedback}
        <Link className="more" href="#/workspaces" onClick={clearInvitation}>
          My workspaces
        </Link>
      </section>
    </main>
  );
}

function WorkspaceDashboard({
  account,
  expired,
}: {
  account: AccountView;
  expired: () => void;
}) {
  const [selected, setSelected] = useState("");
  const [create, setCreate] = useState(false);
  const [filter, setFilter] = useState("");
  const result = useWorkspaceQuery<WorkspaceView[]>(
    account,
    ["list"],
    "workspaces",
  );
  const { run, busy, feedback } = useActions(account, expired);
  useEffect(() => {
    if (result.error instanceof Failure && result.error.status === 401)
      expired();
  }, [result.error]);
  const workspaces = result.isError ? [] : (result.data ?? []);
  const active = workspaces.find((space) => space.id === selected);
  const missing = !!selected && !!result.data && !active;
  function createWorkspace(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const name = field(e.currentTarget, "name");
    void run(
      () =>
        api<WorkspaceView>("workspaces", "POST", { account, body: { name } }),
      (space) => {
        setSelected(space.id);
        setCreate(false);
      },
      "Workspace created.",
    );
  }
  return (
    <main className="account-main workspace-main">
      <div className="workspace-title">
        <div>
          <small className="eyebrow">Team spaces</small>
          <h1>My workspaces</h1>
          <p>
            Welcome, {account.displayName}. Choose a workspace to manage your
            team.
          </p>
        </div>
        <Button className="primary" onClick={() => setCreate(true)}>
          <Plus /> New workspace
        </Button>
      </div>
      {!create && feedback}
      {result.isError ? (
        <section role="alert" className="identity-panel">
          Unable to verify your workspaces.{" "}
          <Button onClick={() => void result.refetch()}>Retry</Button>
        </section>
      ) : result.isPending ? (
        <p role="status">Loading your workspaces…</p>
      ) : (
        <div className="workspace-layout">
          <aside
            className="identity-panel workspace-picker"
            aria-label="Workspace selector"
          >
            <h2>
              <Building2 /> Workspaces
            </h2>
            {workspaces.length > 0 && (
              <Input
                label="Filter workspaces"
                type="search"
                placeholder="Filter workspaces"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            )}
            {workspaces
              .filter((space) =>
                space.name.toLowerCase().includes(filter.toLowerCase()),
              )
              .map((space) => (
                <Button
                  key={space.id}
                  className={
                    "workspace-choice " +
                    (selected === space.id ? "chosen-space" : "")
                  }
                  aria-pressed={selected === space.id}
                  onClick={() => setSelected(space.id)}
                >
                  <span className="workspace-icon">
                    <Building2 />
                  </span>
                  <span>
                    <strong>{space.name}</strong>
                    <small>
                      {space.archivedAt ? "Archived · " : ""}
                      {roleNames[space.role]}
                    </small>
                  </span>
                </Button>
              ))}
            {!workspaces.length && <p>You haven't joined a workspace yet.</p>}
            {pendingInvitation() && (
              <Link className="button" href="#/invite">
                Continue to invitation
              </Link>
            )}
          </aside>
          {active ? (
            <WorkspaceDetail
              key={account.sessionId + active.id + active.grantRevision}
              account={account}
              space={active}
              expired={expired}
              left={() => setSelected("")}
            />
          ) : (
            <section className="identity-panel workspace-welcome">
              <Building2 />
              <h2>
                {missing
                  ? "Workspace access ended"
                  : workspaces.length
                    ? "Choose a workspace"
                    : "Create your first workspace"}
              </h2>
              <p role={missing ? "alert" : undefined}>
                {missing
                  ? "Your membership may have changed. Choose an available workspace."
                  : workspaces.length
                    ? "Select a team space to see its members and settings."
                    : "A workspace is the home for your team. You will be its owner and can invite collaborators."}
              </p>
              {!workspaces.length && (
                <Button className="primary" onClick={() => setCreate(true)}>
                  Create workspace
                </Button>
              )}
            </section>
          )}
        </div>
      )}
      {create && (
        <Modal title="Create workspace" close={() => setCreate(false)}>
          <form className="workspace-form" onSubmit={createWorkspace}>
            <Input label="Workspace name" name="name" required maxLength={64} />
            <p>You will be the owner of this new workspace.</p>
            {feedback}
            <Button type="submit" className="primary" disabled={busy}>
              Create workspace
            </Button>
          </form>
        </Modal>
      )}
    </main>
  );
}

type ConfirmAction = {
  title: string;
  description: string;
  path: string;
  method: string;
  body?: object;
  transfer?: boolean;
};
function WorkspaceDetail({
  account,
  space,
  expired,
  left,
}: {
  account: AccountView;
  space: WorkspaceView;
  expired: () => void;
  left: () => void;
}) {
  const root = "workspaces/" + space.id;
  const owner = space.role === "owner";
  const manager = owner || space.role === "administrator";
  const [confirmation, setConfirmation] = useState<ConfirmAction | null>(null);
  const [share, setShare] = useState("");
  const [reveal, setReveal] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const { busy, run, feedback } = useActions(account, expired);
  const detail = useWorkspaceQuery<WorkspaceView>(
    account,
    [space.id, "detail"],
    root,
  );
  const members = useWorkspaceQuery<MemberView[]>(
    account,
    [space.id, "members", String(space.grantRevision)],
    root + "/members",
    !space.archivedAt && !!detail.data && !detail.isError,
  );
  const invites = useWorkspaceQuery<InvitationView[]>(
    account,
    [space.id, "invites", String(space.grantRevision)],
    root + "/invitations",
    manager && !space.archivedAt && !!detail.data && !detail.isError,
  );
  const client = useQueryClient();
  const failed = detail.error ?? members.error ?? invites.error;
  useEffect(() => {
    if (failed instanceof Failure && failed.status === 401) expired();
    if (failed instanceof Failure && [403, 404].includes(failed.status)) {
      const listKey = [...prefix(account), "list"];
      if (failed.status === 404) {
        void client.cancelQueries({ queryKey: listKey }).then(() => {
          client.setQueryData<WorkspaceView[]>(listKey, (old) =>
            old?.filter((item) => item.id !== space.id),
          );
          return client.invalidateQueries({ queryKey: listKey });
        });
      } else void client.invalidateQueries({ queryKey: listKey });
    }
  }, [failed]);
  // Reject details from an earlier grant or workspace revision during a list refresh.
  if (
    detail.isError ||
    (failed instanceof Failure && [401, 403, 404].includes(failed.status)) ||
    (detail.data && detail.data.grantRevision !== space.grantRevision) ||
    (detail.data && !!detail.data.archivedAt !== !!space.archivedAt)
  )
    return (
      <section className="identity-panel" role="alert">
        Workspace access changed.{" "}
        <Button
          onClick={() =>
            void client.invalidateQueries({ queryKey: prefix(account) })
          }
        >
          Refresh access
        </Button>
      </section>
    );
  if (!detail.data || detail.isPending)
    return <p role="status">Verifying workspace access…</p>;
  function submit(
    e: FormEvent<HTMLFormElement>,
    method: string,
    path: string,
    body: object,
    text: string,
  ) {
    e.preventDefault();
    void run(
      () => api(path, method, { account, body }),
      () => {},
      text,
    );
  }
  function execute(password?: string) {
    if (!confirmation) return;
    const action = confirmation;
    setConfirmation(null);
    const body = action.transfer
      ? { ...action.body, currentPassword: password }
      : action.body;
    void run(
      () =>
        api(action.path, action.method, { account, ...(body ? { body } : {}) }),
      () => {
        if (action.path.endsWith("/leave")) left();
      },
      "Workspace updated.",
    );
  }
  function confirm(action: ConfirmAction) {
    setConfirmation(action);
  }
  return (
    <div className="workspace-detail">
      <section className="workspace-heading">
        <div className="workspace-icon">
          <Building2 />
        </div>
        <div>
          <h2>{detail.data.name}</h2>
          <p>
            <ShieldCheck /> {roleNames[space.role]}
            {space.archivedAt ? " · Archived" : ""}
          </p>
        </div>
      </section>
      {feedback}
      {space.archivedAt ? (
        <section className="identity-panel">
          <h2>Archived workspace</h2>
          <p>Reopen this workspace to restore team access.</p>
          <Button
            className="primary"
            disabled={busy}
            onClick={() =>
              confirm({
                title: "Reopen workspace?",
                description: "Active members will regain access.",
                path: root + "/reopen",
                method: "POST",
              })
            }
          >
            Reopen workspace
          </Button>
        </section>
      ) : (
        <>
          {manager && (
            <section className="identity-panel">
              <h2>
                <Settings /> Workspace settings
              </h2>
              <form
                className="workspace-form"
                key={detail.data.revision}
                onSubmit={(e) =>
                  submit(
                    e,
                    "PATCH",
                    root,
                    {
                      name: field(e.currentTarget, "name"),
                      revision: String(detail.data!.revision),
                    },
                    "Workspace name saved.",
                  )
                }
              >
                <Input
                  label="Workspace name"
                  name="name"
                  defaultValue={detail.data.name}
                  maxLength={64}
                  required
                />
                <Button type="submit" disabled={busy}>
                  Save name
                </Button>
              </form>
            </section>
          )}
          <section className="identity-panel">
            <h2>
              <Users /> Members
            </h2>
            {members.isError ? (
              <p role="alert">
                Unable to verify member access.{" "}
                <Button onClick={() => void members.refetch()}>Retry</Button>
              </p>
            ) : members.isPending ? (
              <p role="status">Loading members…</p>
            ) : (
              members.data?.map((member) => (
                <div
                  className="member-row"
                  key={member.accountId + member.revision}
                >
                  <div className="member-person">
                    <Avatar name={member.displayName} />
                    <div>
                      <strong>
                        {member.displayName}
                        {member.accountId === account.id ? " (you)" : ""}
                      </strong>
                      <small>{roleNames[member.role]}</small>
                    </div>
                  </div>
                  {member.accountId !== account.id &&
                    canManage(space.role, member.role) && (
                      <div className="member-controls">
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            confirm({
                              title: "Change member role?",
                              description:
                                "Update " +
                                member.displayName +
                                "'s permissions.",
                              path: root + "/members/" + member.accountId,
                              method: "PATCH",
                              body: {
                                role: field(e.currentTarget, "role"),
                                revision: String(member.revision),
                              },
                            });
                          }}
                        >
                          <Select
                            label={"Role for " + member.displayName}
                            name="role"
                            defaultValue={member.role}
                          >
                            <RoleOptions owner={owner} />
                          </Select>
                          <Button disabled={busy} type="submit">
                            Change role
                          </Button>
                        </form>
                        <Button
                          disabled={busy}
                          onClick={() =>
                            confirm({
                              title: "Remove member?",
                              description:
                                member.displayName +
                                " will lose workspace access.",
                              path: root + "/members/" + member.accountId,
                              method: "DELETE",
                              body: { revision: String(member.revision) },
                            })
                          }
                        >
                          Remove
                        </Button>
                        {owner && (
                          <Button
                            disabled={busy}
                            onClick={() =>
                              confirm({
                                title: "Transfer ownership?",
                                description:
                                  member.displayName +
                                  " will become owner. Your role will change to Administrator.",
                                path: root + "/transfer",
                                method: "POST",
                                body: {
                                  accountId: member.accountId,
                                  revision: String(member.revision),
                                },
                                transfer: true,
                              })
                            }
                          >
                            Transfer ownership
                          </Button>
                        )}
                      </div>
                    )}
                </div>
              ))
            )}
          </section>
          {manager && (
            <section className="identity-panel">
              <h2>
                <Link2 /> Invitations
              </h2>
              <p>
                Share a one-use link privately. Anyone signed in with the link
                can accept it within 24 hours.
              </p>
              <form
                className="workspace-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const role = field(e.currentTarget, "role");
                  void run(
                    () =>
                      api<InvitationView & { token: string }>(
                        root + "/invitations",
                        "POST",
                        { account, body: { role } },
                      ),
                    (invite) => {
                      setShare(location.origin + "/#/invite/" + invite.token);
                      setReveal(false);
                      setCopyStatus("");
                    },
                    "Invitation created.",
                  );
                }}
              >
                <Select label="Invited role" name="role" defaultValue="editor">
                  <RoleOptions owner={owner} />
                </Select>
                <Button className="primary" disabled={busy} type="submit">
                  Create invitation
                </Button>
              </form>
              {share && (
                <div className="invite-share">
                  <strong>Invitation ready</strong>
                  <p>
                    Copy the link or reveal it to share manually. Closing this
                    panel discards the link.
                  </p>
                  <div className="workspace-actions">
                    <Button
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(share)
                          .then(() => setCopyStatus("Copied invitation link."))
                          .catch(() =>
                            setCopyStatus(
                              "Clipboard unavailable. Reveal the link to copy manually.",
                            ),
                          )
                      }
                    >
                      Copy invitation link
                    </Button>
                    <Button onClick={() => setReveal(!reveal)}>
                      {reveal ? "Hide" : "Reveal"} link
                    </Button>
                    <Button onClick={() => setShare("")}>Done</Button>
                  </div>
                  {reveal && (
                    <Input
                      label="Invitation link"
                      readOnly
                      value={share}
                      onFocus={(e) => e.target.select()}
                    />
                  )}
                  <p role="status">{copyStatus}</p>
                </div>
              )}
              <h3>Pending invitations</h3>
              {invites.isError ? (
                <p role="alert">Unable to verify invitations.</p>
              ) : invites.isPending ? (
                <p role="status">Loading invitations…</p>
              ) : !invites.data?.length ? (
                <p>No pending invitations.</p>
              ) : (
                invites.data.map((invite) => (
                  <div className="member-row" key={invite.id}>
                    <div>
                      <strong>{roleNames[invite.role]}</strong>
                      <small>
                        Expires {new Date(invite.expiresAt).toLocaleString()}
                      </small>
                    </div>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        confirm({
                          title: "Revoke invitation?",
                          description: "The invitation link will stop working.",
                          path: root + "/invitations/" + invite.id,
                          method: "DELETE",
                        })
                      }
                    >
                      Revoke
                    </Button>
                  </div>
                ))
              )}
            </section>
          )}
          <section className="identity-panel">
            <h2>Workspace access</h2>
            {owner ? (
              <>
                <p>
                  Archive this workspace to suspend team access. You can reopen
                  it later.
                </p>
                <Button
                  disabled={busy}
                  onClick={() =>
                    confirm({
                      title: "Archive workspace?",
                      description:
                        "Team access will be suspended and outstanding invitations revoked.",
                      path: root + "/archive",
                      method: "POST",
                    })
                  }
                >
                  Archive workspace
                </Button>
              </>
            ) : (
              <>
                <p>Leaving will end your access to this workspace.</p>
                <Button
                  disabled={busy}
                  onClick={() =>
                    confirm({
                      title: "Leave workspace?",
                      description: "You will need a new invitation to return.",
                      path: root + "/leave",
                      method: "POST",
                    })
                  }
                >
                  Leave workspace
                </Button>
              </>
            )}
          </section>
        </>
      )}
      {confirmation &&
        (confirmation.transfer ? (
          <Modal title={confirmation.title} close={() => setConfirmation(null)}>
            <form
              className="workspace-form"
              onSubmit={(e) => {
                e.preventDefault();
                execute(field(e.currentTarget, "password"));
              }}
            >
              <p>{confirmation.description}</p>
              <Input
                label="Current password"
                type="password"
                name="password"
                autoComplete="current-password"
                required
              />
              <Button className="primary" type="submit">
                Confirm transfer
              </Button>
            </form>
          </Modal>
        ) : (
          <Confirm
            title={confirmation.title}
            close={() => setConfirmation(null)}
            confirm={() => execute()}
          >
            {confirmation.description}
          </Confirm>
        ))}
    </div>
  );
}
