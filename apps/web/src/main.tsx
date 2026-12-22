import {
  lazy,
  Suspense,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Bell,
  BookOpen,
  Building2,
  ChevronRight,
  ChevronsUpDown,
  Files,
  House,
  Kanban,
  Menu,
  PanelLeft,
  Search,
  Settings,
  Users,
} from "lucide-react";
import {
  Button,
  IconButton,
  Link,
  Boundary,
  Confirm,
  Dropdown,
  Empty,
  Input,
  Modal,
  Select,
  Skeleton,
  Toast,
} from "./ui";
import { Connection } from "./health";
import { docLink, documents, tasks } from "./fixtures";
import {
  Avatar,
  Board,
  DocList,
  DocumentView,
  Home,
  Library,
  Notifications,
} from "./pages";
import "./style.css";
import { readPath } from "./invitation";
const Identity = lazy(() => import("./Identity"));
const Workspaces = lazy(() => import("./Workspaces"));
const Landing = lazy(() => import("./Landing"));
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, retryDelay: 500 } },
});
const routes = [
  { path: "home", label: "Home", icon: House },
  { path: "documents", label: "Documents", icon: Files },
  { path: "shared", label: "Shared documents", icon: Users },
  { path: "boards", label: "Tasks & boards", icon: Kanban },
  { path: "notifications", label: "Notifications", icon: Bell },
  { path: "settings", label: "Settings", icon: Settings },
];
type Overlay = "drawer" | "search" | "reset" | null;
function SearchPreview() {
  const [text, setText] = useState("");
  const q = text.trim().toLowerCase();
  const docs = documents.filter((d) => d.title.toLowerCase().includes(q));
  const results = tasks.filter((t) => t.name.toLowerCase().includes(q));
  return (
    <>
      <Input
        label="Search samples"
        type="search"
        placeholder="Search documents and tasks"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <small>Harbor Lab · Sample titles only</small>
      {docs.length > 0 && <DocList items={docs} />}
      {results.length > 0 && (
        <ul className="list">
          {results.map((t) => (
            <li key={t.name}>
              <Link href="#/boards">
                <Kanban />
                {t.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!docs.length && !results.length && (
        <Empty>No samples match this search.</Empty>
      )}
    </>
  );
}
function Shell() {
  const [path, setPath] = useState(readPath);
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [theme, setTheme] = useState(
    document.documentElement.dataset.theme ?? "system",
  );
  const [notice, setNotice] = useState("");
  const main = useRef<HTMLElement>(null);
  const focusedPath = useRef(path);
  const doc = documents.find((d) => path === "documents/" + d.id);
  const route = routes.find((r) => r.path === (doc ? "documents" : path));
  const label = doc?.title ?? route?.label ?? "Page unavailable";
  function changeTheme(value: string) {
    setTheme(value);
    document.documentElement.dataset.theme = value;
    try {
      localStorage.setItem("syncharbor.theme", value);
      setNotice("Theme set to " + value);
    } catch {
      setNotice("Theme applied for this visit. Storage is unavailable.");
    }
  }
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    document.title =
      path === "invite" ||
      path === "workspaces" ||
      path.startsWith("workspaces/")
        ? "Workspaces · SyncHarbor"
        : ["register", "login", "account"].includes(path)
          ? "Account · SyncHarbor"
          : (path === "about" ? "About" : label) + " · SyncHarbor preview";
  }, [path, label]);
  useLayoutEffect(() => {
    if (focusedPath.current === path) return;
    focusedPath.current = path;
    main.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [path]);
  useEffect(() => {
    function navigate() {
      setOverlay(null);
      setPath(readPath());
    }
    function shortcut(e: KeyboardEvent) {
      if (
        !e.isComposing &&
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === "k" &&
        ![
          "about",
          "register",
          "login",
          "account",
          "workspaces",
          "invite",
        ].includes(readPath()) &&
        !readPath().startsWith("workspaces/")
      ) {
        e.preventDefault();
        setOverlay("search");
      }
    }
    const wide = matchMedia("(min-width:768px)");
    function resize() {
      if (wide.matches)
        setOverlay((value) => (value === "drawer" ? null : value));
    }
    addEventListener("hashchange", navigate);
    addEventListener("keydown", shortcut);
    wide.addEventListener("change", resize);
    return () => {
      removeEventListener("hashchange", navigate);
      removeEventListener("keydown", shortcut);
      wide.removeEventListener("change", resize);
    };
  }, []);
  const close = () => setOverlay(null);
  const appearance = (
    <Select
      label="Theme"
      value={theme}
      onChange={(e) => changeTheme(e.target.value)}
    >
      <option value="system">System</option>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
    </Select>
  );
  if (
    path === "workspaces" ||
    path.startsWith("workspaces/") ||
    path === "invite"
  )
    return (
      <Suspense fallback={<main role="main">Checking workspace access…</main>}>
        <Workspaces
          path={path}
          appearance={appearance}
          changeTheme={changeTheme}
        />
        <Toast message={notice} />
      </Suspense>
    );
  if (["register", "login", "account"].includes(path))
    return (
      <Suspense fallback={<main role="main">Checking session…</main>}>
        <Identity
          key={path}
          path={path}
          appearance={appearance}
          changeTheme={changeTheme}
        />
        <Toast message={notice} />
      </Suspense>
    );
  if (path === "about")
    return (
      <Suspense fallback={<Skeleton />}>
        <Landing />
      </Suspense>
    );
  const nav = (
    <nav
      aria-label="Workspace"
      onClick={(e) => {
        if ((e.target as Element).closest("a")) close();
      }}
    >
      <Dropdown
        trigger={
          <>
            <span className="workspace-icon">
              <Building2 />
            </span>
            <span>
              Harbor Lab <small>Sample workspace</small>
              <span className="sr-only"> Choose workspace</span>
            </span>
            <ChevronsUpDown />
          </>
        }
      >
        <strong>Harbor Lab</strong>
        <p>Explore this sample or open your own team workspaces.</p>
        <Link className="button" href="#/workspaces">
          My workspaces
        </Link>
      </Dropdown>
      <button className="search" onClick={() => setOverlay("search")}>
        <Search />
        Search <kbd>Ctrl K</kbd>
      </button>
      <h2>Workspace</h2>
      {routes.slice(0, -1).map((r) => (
        <Link
          key={r.path}
          href={"#/" + r.path}
          aria-current={route === r ? "page" : undefined}
        >
          <r.icon />
          {r.label}
        </Link>
      ))}
      <h2>Favorites</h2>
      {documents.slice(0, 3).map((d) => (
        <Link href={docLink(d.id)} key={d.id}>
          <d.icon className={d.tone} />
          {d.title}
        </Link>
      ))}
      <div className="grow" />
      <Link href="#/account">
        <Users />
        My account
      </Link>
      <Link href="#/about">
        <BookOpen />
        About SyncHarbor
      </Link>
      <Link
        href="#/settings"
        aria-current={path === "settings" ? "page" : undefined}
      >
        <Settings />
        Settings
      </Link>
    </nav>
  );
  let content: ReactNode;
  switch (path) {
    case "home":
      content = <Home />;
      break;
    case "documents":
    case "shared":
      content = <Library key={path} shared={path === "shared"} />;
      break;
    case "boards":
      content = <Board />;
      break;
    case "notifications":
      content = <Notifications />;
      break;
    case "settings":
      content = (
        <section>
          <h1>Settings</h1>
          <h2>Appearance</h2>
          {appearance}
          <Button
            onClick={() => setOverlay("reset")}
            disabled={theme === "system"}
          >
            Reset theme
          </Button>
          <Link className="button primary" href="#/account">
            Account settings
          </Link>
        </section>
      );
      break;
    default:
      content = doc ? (
        <DocumentView doc={doc} />
      ) : (
        <section>
          <h1>Page unavailable</h1>
          <Link className="more" href="#/home">
            Return home
          </Link>
        </section>
      );
  }
  return (
    <div className={collapsed ? "shell collapsed" : "shell"}>
      <Link
        href="#main"
        className="skip"
        onClick={(e) => {
          e.preventDefault();
          main.current?.focus();
        }}
      >
        Skip to content
      </Link>
      {!collapsed && (
        <aside className="sidebar">
          <Link className="brand" href="#/home">
            <span className="mark" />
            SyncHarbor
          </Link>
          {nav}
        </aside>
      )}
      <div className="workspace">
        <header>
          <div className="desktop">
            <IconButton
              label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => setCollapsed(!collapsed)}
            >
              <PanelLeft />
            </IconButton>
          </div>
          <div className="mobile">
            <IconButton
              label="Open navigation"
              onClick={() => setOverlay("drawer")}
            >
              <Menu />
            </IconButton>
          </div>
          <Link
            className="mobile mark"
            href="#/home"
            aria-label="SyncHarbor home"
          />
          <nav aria-label="Breadcrumb">
            <Link href="#/home">Harbor Lab</Link>
            <ChevronRight />
            {doc && (
              <>
                <Link href="#/documents">Documents</Link>
                <ChevronRight />
              </>
            )}
            <span aria-current="page">{label}</span>
          </nav>
          <div className="grow" />
          <div className="quick visible-search">
            <IconButton
              label="Search workspace"
              onClick={() => setOverlay("search")}
            >
              <Search />
            </IconButton>
          </div>
          <Connection />
          <Dropdown
            label="MC · Preview profile"
            trigger={<Avatar name="Maya Chen" />}
          >
            <strong>Maya Chen</strong>
            <small>Sample profile · Preview only</small>
            {appearance}
            <Link className="more" href="#/settings">
              <Settings />
              Settings
            </Link>
          </Dropdown>
        </header>
        <main id="main" tabIndex={-1} ref={main}>
          <div className="preview">
            <span>Preview</span> Synthetic workspace data
          </div>
          <Boundary key={path}>{content}</Boundary>
        </main>
      </div>
      {overlay === "drawer" && (
        <Modal title="SyncHarbor" drawer close={close}>
          {nav}
        </Modal>
      )}
      {overlay === "search" && (
        <Modal title="Search preview" close={close}>
          <SearchPreview />
        </Modal>
      )}
      {overlay === "reset" && (
        <Confirm
          title="Reset appearance?"
          close={close}
          confirm={() => {
            changeTheme("system");
            close();
          }}
        >
          Follow your system theme on this browser.
        </Confirm>
      )}
      <Toast message={notice} />
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={queryClient}>
    <Boundary>
      <Shell />
    </Boundary>
  </QueryClientProvider>,
);
