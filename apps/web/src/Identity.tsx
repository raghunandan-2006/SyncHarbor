import {
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Monitor,
  ShieldCheck,
  UserRound,
  LogOut,
  ArrowLeft,
} from "lucide-react";
import type { AccountView, SessionView } from "@syncharbor/contracts";
import { Button, Link, Input, Select } from "./ui";
import { Landscape } from "./Landscape";
import "./identity.css";
import { pendingInvitation, clearInvitation } from "./invitation";

export class Failure extends Error {
  constructor(
    public status: number,
    public wait: number,
  ) {
    super();
  }
}
export async function api<T = void>(
  path: string,
  method = "GET",
  options: {
    body?: object;
    csrf?: string;
    account?: AccountView;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const { body, account, csrf, signal } = options;
  const response = await fetch("/api/v1/" + path, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(12000)])
      : AbortSignal.timeout(12000),
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      ...(account
        ? {
            "X-Session-Id": account.sessionId,
            "X-CSRF-Token": account.csrf,
            "If-Match": '"' + account.revision + '"',
          }
        : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok)
    throw new Failure(
      response.status,
      Number(response.headers.get("Retry-After")) || 0,
    );
  return response.status === 204 ? (undefined as T) : response.json();
}

function Password({ label, name }: { label: string; name: string }) {
  const [show, set] = useState(false);
  const creating = name === "newPassword";
  return (
    <div className="password">
      <Input
        label={label}
        name={name}
        autoComplete={creating ? "new-password" : "current-password"}
        type={show ? "text" : "password"}
        required
        aria-describedby={creating ? "strength" : undefined}
      />
      <button
        type="button"
        aria-label={(show ? "Hide " : "Show ") + label.toLowerCase()}
        aria-pressed={show}
        onClick={() => set(!show)}
      >
        {show ? <EyeOff /> : <Eye />}
      </button>
      {creating && (
        <small id="strength">
          Use 15–128 characters. Avoid common phrases, repeated patterns and
          your email.
        </small>
      )}
    </div>
  );
}
function Sessions({
  account,
  revoke,
  busy,
  expired,
}: {
  account: AccountView;
  revoke: (id: string) => void;
  busy: boolean;
  expired: () => void;
}) {
  const result = useQuery({
    queryKey: ["sessions", account.id, account.sessionId],
    queryFn: ({ signal }) =>
      api<SessionView[]>("me/sessions", "GET", { account, signal }),
    retry: false,
    gcTime: 0,
    networkMode: "always",
  });
  const invalid =
    result.error instanceof Failure && result.error.status === 401;
  useEffect(() => {
    if (invalid) expired();
  }, [invalid, expired]);
  return (
    <section className="identity-panel">
      <h2>
        <Monitor />
        Active sessions
      </h2>
      <p>
        Revoke access on another browser. Sessions end after 30 minutes of
        inactivity or 12 hours.
      </p>
      {result.isPending ? (
        <p role="status">Checking sessions…</p>
      ) : result.isError ? (
        <div role="alert">
          Couldn’t verify sessions.{" "}
          <Button onClick={() => void result.refetch()}>Retry</Button>
        </div>
      ) : (
        result.data.map((session, i) => (
          <div className="session-row" key={session.id}>
            <div>
              <strong>
                {session.current ? "This browser" : "Other session " + (i + 1)}
              </strong>
              <small>
                Started {new Date(session.issuedAt).toLocaleString()}
              </small>
              <small>
                Last active {new Date(session.activeAt).toLocaleString()}
              </small>
            </div>
            {session.current ? (
              <span className="active-dot">Current</span>
            ) : (
              <Button disabled={busy} onClick={() => revoke(session.id)}>
                Revoke<span className="sr-only"> session {i + 1}</span>
              </Button>
            )}
          </div>
        ))
      )}
      <Button
        onClick={() => void result.refetch()}
        disabled={busy || result.isFetching}
      >
        Refresh sessions
      </Button>
    </section>
  );
}
let justRegistered = false;
const channelName = "syncharbor.identity";
const messages: Record<number, string> = {
  401: "Check your email and password and try again.",
  403: "Access denied. Check your current password or reload to renew your session.",
  404: "This session is no longer available. Refresh your sessions.",
  409: "Registration unavailable. Try signing in or use another address.",
  412: "Your profile changed in another tab. Reload to see the latest version.",
  422: "Check your email, display name and password requirements.",
  429: "Too many attempts. Please wait before trying again.",
};
export default function Identity({
  path,
  appearance,
  changeTheme,
}: {
  path: string;
  appearance: ReactNode;
  changeTheme: (value: string) => void;
}) {
  const client = useQueryClient();
  const [created] = useState(() => justRegistered && path === "login");
  useEffect(() => {
    justRegistered = false;
  }, []);
  const [account, setAccount] = useState<AccountView | null>(null);
  const [phase, setPhase] = useState<
    "checking" | "anonymous" | "offline" | "expired" | "denied" | "ready"
  >("checking");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [seconds, setSeconds] = useState(0);
  const alert = useRef<HTMLDivElement>(null),
    heading = useRef<HTMLHeadingElement>(null);
  const epoch = useRef(0),
    current = useRef<AccountView | null>(null),
    channel = useRef<BroadcastChannel | null>(null);
  function clear() {
    epoch.current++;
    current.current = null;
    setAccount(null);
    client.clear();
    setError("");
    setNotice("");
    setBusy(false);
  }
  function expired() {
    clear();
    setPhase("expired");
  }
  async function verify(background = false) {
    const version = epoch.current;
    if (!background) setPhase("checking");
    try {
      const view = await api<AccountView>("me");
      if (version !== epoch.current) return;
      if (current.current && current.current.sessionId !== view.sessionId) {
        expired();
        return;
      }
      if (!background || !current.current) {
        if (
          !current.current &&
          view.theme !== document.documentElement.dataset.theme
        )
          changeTheme(view.theme);
        current.current = view;
        setAccount(view);
        setPhase("ready");
      }
    } catch (e) {
      if (version !== epoch.current) return;
      const hadAccount = !!current.current;
      clear();
      setPhase(
        e instanceof Failure && e.status === 401
          ? hadAccount || path === "account"
            ? "expired"
            : "anonymous"
          : e instanceof Failure && e.status === 403
            ? "denied"
            : "offline",
      );
    }
  }
  useEffect(() => {
    void verify();
    const crossTab = () => {
      clear();
      void verify();
    };
    if (typeof BroadcastChannel !== "undefined") {
      channel.current = new BroadcastChannel(channelName);
      channel.current.onmessage = crossTab;
    }
    const focus = () => {
      if (current.current) void verify(true);
    };
    const restore = (e: PageTransitionEvent) => {
      if (e.persisted) crossTab();
    };
    const hide = () => {
      clear();
      setPhase("checking");
    };
    const offline = () => {
      clear();
      setPhase("offline");
    };
    const timer = setInterval(focus, 15000);
    addEventListener("focus", focus);
    addEventListener("pageshow", restore);
    addEventListener("pagehide", hide);
    addEventListener("offline", offline);
    return () => {
      epoch.current++;
      channel.current?.close();
      channel.current = null;
      clearInterval(timer);
      removeEventListener("focus", focus);
      removeEventListener("pageshow", restore);
      removeEventListener("pagehide", hide);
      removeEventListener("offline", offline);
      client.clear();
    };
  }, []);
  useLayoutEffect(() => {
    heading.current?.focus();
  }, [phase]);
  useEffect(() => {
    if (error) alert.current?.focus();
  }, [error]);
  useEffect(() => {
    if (seconds > 0) {
      const id = setTimeout(() => setSeconds(seconds - 1), 1000);
      return () => clearTimeout(id);
    }
  }, [seconds]);
  useEffect(() => {
    if (!account) return;
    const timer = setTimeout(
      expired,
      Math.max(
        0,
        Math.min(Date.parse(account.expiresAt), Date.parse(account.idleUntil)) -
          Date.now(),
      ),
    );
    return () => clearTimeout(timer);
  }, [account]);
  function run(work: () => Promise<void>) {
    if (busy) return;
    const version = ++epoch.current;
    setBusy(true);
    setError("");
    setNotice("");
    void work()
      .catch((e) => {
        if (version !== epoch.current) return;
        if (account && e instanceof Failure && e.status === 401) {
          expired();
          return;
        }
        if (
          account &&
          (!(e instanceof Failure) || e.status >= 500) &&
          !(e instanceof Error && e.name === "Validation")
        ) {
          clear();
          setPhase("offline");
          return;
        }
        if (e instanceof Failure) {
          setError(
            messages[e.status] ??
              "The service is unavailable. Please try again.",
          );
          setSeconds(e.wait);
        } else
          setError(
            e instanceof Error && e.name === "Validation"
              ? e.message
              : "Couldn’t confirm this action. Check your connection and reload.",
          );
      })
      .finally(() => {
        if (version === epoch.current) setBusy(false);
      });
  }
  const register = path === "register";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const field = (key: string) => String(data.get(key) ?? "");
    const displayName = field("displayName").trim();
    const password = field("newPassword");
    const email = field("email").trim();
    const action = form.name;
    run(async () => {
      function invalid(message: string): never {
        const err = new Error(message);
        err.name = "Validation";
        throw err;
      }
      if (
        data.has("displayName") &&
        (!displayName || [...displayName].length > 64)
      )
        invalid("Enter a display name with 1–64 characters.");
      if (data.has("email") && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        invalid("Enter a valid email address.");
      if (
        data.has("newPassword") &&
        ([...password].length < 15 || [...password].length > 128)
      )
        invalid("Use a password with 15–128 characters.");
      if (data.has("currentPassword") && !field("currentPassword"))
        invalid("Enter your password.");
      if (!account) {
        const { csrf } = await api<{ csrf: string }>("auth/csrf");
        if (register) {
          await api("auth/register", "POST", {
            csrf,
            body: { displayName, email, password },
          });
          form.reset();
          justRegistered = true;
          location.hash = "/login";
          return;
        }
        await api("auth/login", "POST", {
          csrf,
          body: { email, password: field("currentPassword") },
        });
        clear();
        channel.current?.postMessage("changed");
        if (path === "account") await verify();
        else location.hash = "/account";
        return;
      }
      if (action === "profile") {
        const theme = field("theme");
        await api("me", "PATCH", { account, body: { displayName, theme } });
        changeTheme(theme);
        setNotice("Profile saved.");
      } else {
        await api("me/password", "POST", {
          account,
          body: {
            currentPassword: field("currentPassword"),
            newPassword: password,
          },
        });
        form.reset();
        client.clear();
        current.current = null;
        channel.current?.postMessage("changed");
        setNotice("Password changed. Other sessions signed out.");
      }
      await verify();
    });
  }
  function logout() {
    run(async () => {
      setPhase("checking");
      client.clear();
      try {
        await api("auth/logout", "POST", { account: account! });
      } catch (e) {
        clear();
        channel.current?.postMessage("changed");
        setPhase(
          e instanceof Failure && e.status === 401 ? "expired" : "offline",
        );
        return;
      }
      clear();
      clearInvitation();
      channel.current?.postMessage("changed");
      setPhase("anonymous");
      location.hash = "/login";
    });
  }
  const disabled = busy || seconds > 0;
  const submitButton = (text: string) => (
    <Button type="submit" className="primary" disabled={disabled}>
      {busy ? "Working…" : seconds ? "Retry in " + seconds + " s" : text}
      <ArrowRight />
    </Button>
  );
  const feedback = (
    <>
      {error && (
        <div role="alert" tabIndex={-1} ref={alert} className="identity-error">
          {error}
        </div>
      )}
      <div role="status" className="identity-notice">
        {notice}
      </div>
    </>
  );
  const title =
    phase === "checking"
      ? "Checking session…"
      : phase === "offline"
        ? "Can’t verify your session"
        : phase === "denied"
          ? "Access denied"
          : phase === "expired"
            ? "Sign in to continue"
            : register
              ? "Create account"
              : "Welcome back";
  return (
    <div className="identity">
      <div className="identity-bar">
        <Link className="brand" href="#/about">
          <span className="mark" />
          SyncHarbor
        </Link>
        <Link className="more" href="#/home">
          <ArrowLeft />
          Workspace preview
        </Link>
        {account ? (
          <Button disabled={busy} onClick={logout}>
            <LogOut />
            Sign out
          </Button>
        ) : (
          appearance
        )}
      </div>
      {account && phase === "ready" ? (
        <main className="account-main" key={account.sessionId}>
          <div>
            <small className="eyebrow">Personal account</small>
            <h1 tabIndex={-1} ref={heading}>
              Account settings
            </h1>
            <p>{account.email}</p>
            <Link
              className="button primary"
              href={pendingInvitation() ? "#/invite" : "#/workspaces"}
            >
              {pendingInvitation() ? "Continue to invitation" : "My workspaces"}{" "}
              <ArrowRight />
            </Link>
          </div>
          {feedback}
          <div className="account-grid">
            <div>
              <form
                className="identity-panel"
                name="profile"
                key={account.revision}
                onSubmit={submit}
                noValidate
              >
                <h2>
                  <UserRound />
                  Profile
                </h2>
                <Input
                  label="Display name"
                  name="displayName"
                  autoComplete="nickname"
                  defaultValue={account.displayName}
                  required
                />
                <Select
                  label="Account theme"
                  name="theme"
                  defaultValue={account.theme}
                >
                  <option value="system">System</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </Select>
                {submitButton("Save profile")}
              </form>
              <form
                className="identity-panel"
                name="password"
                onSubmit={submit}
                noValidate
              >
                <h2>
                  <KeyRound />
                  Change password
                </h2>
                <p>Changing your password signs out all other sessions.</p>
                <Password name="currentPassword" label="Current password" />
                <Password name="newPassword" label="New password" />
                {submitButton("Change password")}
              </form>
            </div>
            <div>
              <Sessions
                account={account}
                busy={busy}
                expired={expired}
                revoke={(id) =>
                  run(async () => {
                    await api("me/sessions/" + id, "DELETE", { account });
                    setNotice("Session revoked.");
                    await verify();
                  })
                }
              />
              <section className="identity-panel">
                <h2>
                  <ShieldCheck />
                  This device
                </h2>
                <p>
                  Only the theme is saved locally. Offline document copies are
                  unavailable.
                </p>
                {appearance}
                <Button onClick={() => changeTheme("system")}>
                  Use system theme
                </Button>
              </section>
            </div>
          </div>
        </main>
      ) : (
        <main className="entry-main">
          <div className="entry-art">
            <small className="eyebrow">Local demonstration</small>
            <h2>Your space in SyncHarbor</h2>
            <p>
              Manage your profile, password and signed-in browsers here. The
              workspace preview uses separate sample data.
            </p>
            <Landscape />
          </div>
          <div className="entry-form">
            <h1 ref={heading} tabIndex={-1}>
              {title}
            </h1>
            {phase === "checking" ? (
              <p role="status">Contacting SyncHarbor…</p>
            ) : phase === "offline" || phase === "denied" ? (
              <>
                <p role="alert">
                  Account details are hidden until access is confirmed.
                </p>
                <Button onClick={() => void verify()}>Try again</Button>
              </>
            ) : (
              <>
                <p>
                  {phase === "expired"
                    ? "Your session ended or you’re signed out."
                    : register
                      ? "Use a synthetic address. No verification or recovery email will be sent."
                      : created
                        ? "Account created. Sign in to continue."
                        : "Sign in to manage your local account."}
                </p>
                {feedback}
                <form noValidate onSubmit={submit}>
                  {register && (
                    <Input
                      label="Display name"
                      name="displayName"
                      autoComplete="nickname"
                      required
                    />
                  )}
                  <Input
                    type="email"
                    label="Email address"
                    name="email"
                    autoComplete="username"
                    required
                  />
                  <Password
                    label="Password"
                    name={register ? "newPassword" : "currentPassword"}
                  />
                  {submitButton(register ? "Create account" : "Sign in")}
                </form>
                <Link
                  className="more"
                  href={register ? "#/login" : "#/register"}
                >
                  {register
                    ? "Already registered? Sign in"
                    : "Create an account"}
                </Link>
              </>
            )}
          </div>
        </main>
      )}
    </div>
  );
}
