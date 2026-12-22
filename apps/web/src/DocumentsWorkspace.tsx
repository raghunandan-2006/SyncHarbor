import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Folder,
  FileText,
  ChevronRight,
  ChevronDown,
  Trash2,
  Plus,
} from "lucide-react";
import type {
  AccountView,
  WorkspaceView,
  ResourceTree,
  ResourceView,
  ResourceKind,
  MemberView,
} from "@syncharbor/contracts";
import { api, Failure } from "./Identity";
import { Button, Link, Input, Select, Modal, Dropdown } from "./ui";
import {
  prefix,
  field,
  failure,
  useWorkspaceQuery,
  useActions,
} from "./workspace-data";
const DocumentEditor = lazy(() => import("./DocumentEditor"));

type ResourceDialog =
  | { action: "create"; kind: ResourceKind }
  | { action: "rename" | "move" | "archive" | "recover"; item: ResourceView };

function breadcrumbs(byId: Map<string, ResourceView>, parentId: string | null) {
  const path: ResourceView[] = [];
  let parent = parentId;
  while (parent && path.length < 8) {
    const folder = byId.get(parent);
    if (!folder) break;
    path.unshift(folder);
    parent = folder.parentId;
  }
  return path;
}

export default function DocumentsWorkspace({
  account,
  space,
  expired,
  section,
  resourceId,
}: {
  account: AccountView;
  space: WorkspaceView;
  expired: () => void;
  section: string;
  resourceId: string;
}) {
  const root = "workspaces/" + space.id;
  const url = "#/" + root;
  const writable = space.role !== "viewer";
  const trash = section === "trash";
  const shared = section === "shared";
  const query = useWorkspaceQuery<ResourceTree>(
    account,
    [space.id, String(space.grantRevision), "tree"],
    root + "/tree",
  );
  const deleted = useWorkspaceQuery<ResourceTree>(
    account,
    [space.id, String(space.grantRevision), "trash"],
    root + "/trash",
    trash && writable,
  );
  const detailRequested =
    !!resourceId && (section === "folders" || section === "documents");
  const detail = useWorkspaceQuery<ResourceView>(
    account,
    [space.id, String(space.grantRevision), "resource", section, resourceId],
    root + "/" + section + "/" + encodeURIComponent(resourceId),
    detailRequested,
  );
  const attributionRequested =
    shared || (section === "documents" && !!resourceId);
  const members = useWorkspaceQuery<MemberView[]>(
    account,
    [space.id, "members", String(space.grantRevision)],
    root + "/members",
    attributionRequested,
  );
  const client = useQueryClient();
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<ResourceDialog | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { run, busy, feedback } = useActions(account, expired, (error) => {
    if (!(error instanceof Failure) || error.status !== 409)
      return failure(error);
    if (dialog?.action === "archive" && dialog.item.kind === "folder")
      return "The folder may have children (including archived children) or changed since opening. Refresh and try again.";
    if (dialog?.action === "move")
      return "The destination is unavailable, too deep, or would create a cycle. Refresh and choose a valid destination.";
    if (dialog?.action === "create")
      return "The parent is unavailable, or the workspace or folder depth limit has been reached.";
    return "The resource changed. Refresh and try again.";
  });
  const detailMissing =
    detail.error instanceof Failure && detail.error.status === 404;
  const error =
    query.error ??
    (trash ? deleted.error : null) ??
    (detailRequested && !detailMissing ? detail.error : null) ??
    (attributionRequested ? members.error : null);
  useEffect(() => {
    if (error instanceof Failure && error.status === 401) expired();
    if (error instanceof Failure && [403, 404].includes(error.status))
      void client.invalidateQueries({ queryKey: [...prefix(account), "list"] });
  }, [error]);
  useEffect(() => {
    setDialog(null);
  }, [section, resourceId]);
  useEffect(() => {
    if (!dialog && returnFocus.current) {
      const target = returnFocus.current;
      returnFocus.current = null;
      (target.isConnected ? target : heading.current)?.focus({
        preventScroll: true,
      });
    }
  }, [dialog]);
  const folders = query.data?.folders ?? [];
  const documents = query.data?.documents ?? [];
  const memberNames = new Map(
    members.data?.map((member) => [member.accountId, member.displayName]),
  );
  function author(id: string) {
    if (id === account.id) return "you";
    return (
      memberNames.get(id) ??
      (members.isPending ? "a teammate" : "a member whose name is unavailable")
    );
  }
  const selected = (section === "folders" ? folders : documents).find(
    (item) => item.id === resourceId,
  );
  const current =
    detailRequested && !detail.isError && selected && detail.data
      ? detail.data.revision >= selected.revision
        ? detail.data
        : selected
      : undefined;
  const currentFolder = current?.kind === "folder" ? current : undefined;
  const currentDocument = current?.kind === "document" ? current : undefined;
  const parent = currentFolder?.id ?? currentDocument?.parentId ?? null;
  const folderMap = new Map(folders.map((folder) => [folder.id, folder]));
  const crumbs = breadcrumbs(folderMap, parent);
  const originalLocation = (item: ResourceView) => {
    const path = breadcrumbs(folderMap, item.parentId);
    return path.length && path[0]?.parentId === null
      ? path.map((folder) => folder.name).join(" / ")
      : "Workspace root";
  };
  const moveOptions =
    dialog?.action === "move"
      ? folders.map((folder) => ({
          folder,
          path: breadcrumbs(folderMap, folder.id),
        }))
      : [];
  const movedFolderId =
    dialog?.action === "move" && dialog.item.kind === "folder"
      ? dialog.item.id
      : null;
  const movingHeight = movedFolderId
    ? Math.max(
        1,
        ...moveOptions.map(({ path }) => {
          const offset = path.findIndex(
            (folder) => folder.id === movedFolderId,
          );
          return offset < 0 ? 0 : path.length - offset;
        }),
      )
    : 0;
  const childFolders = new Map<string | null, ResourceView[]>();
  for (const folder of folders) {
    const children = childFolders.get(folder.parentId) ?? [];
    children.push(folder);
    childFolders.set(folder.parentId, children);
  }
  function toggle(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function folderLink(folder: ResourceView) {
    return url + "/folders/" + folder.id;
  }
  function openItem(item: ResourceView) {
    return item.kind === "folder"
      ? folderLink(item)
      : url + "/documents/" + item.id;
  }
  function folderTree(parentId: string | null, depth = 0): ReactNode {
    if (depth >= 8) return null;
    return (
      <ul className="folder-tree">
        {(childFolders.get(parentId) ?? []).map((folder) => {
          const children = childFolders.get(folder.id)?.length;
          const open = expanded.has(folder.id);
          return (
            <li key={folder.id}>
              <div className="tree-row">
                {children ? (
                  <Button
                    className="tree-toggle"
                    aria-label={(open ? "Collapse " : "Expand ") + folder.name}
                    aria-expanded={open}
                    onClick={() => toggle(folder.id)}
                  >
                    {open ? <ChevronDown /> : <ChevronRight />}
                  </Button>
                ) : (
                  <span className="tree-spacer" />
                )}
                <Link
                  href={folderLink(folder)}
                  aria-current={
                    currentFolder?.id === folder.id ? "page" : undefined
                  }
                >
                  <Folder /> {folder.name}
                </Link>
              </div>
              {open && folderTree(folder.id, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  }
  function actions(item: ResourceView) {
    if (!writable) return null;
    if (trash)
      return (
        <Button
          onClick={(e) =>
            openDialog({ action: "recover", item }, e.currentTarget)
          }
        >
          Restore
        </Button>
      );
    return (
      <Dropdown
        label={"Actions for " + item.name}
        trigger={
          <span>
            Actions <ChevronDown />
          </span>
        }
      >
        <Button
          onClick={(e) =>
            openDialog({ action: "rename", item }, e.currentTarget)
          }
        >
          Rename
        </Button>
        <Button
          onClick={(e) => openDialog({ action: "move", item }, e.currentTarget)}
        >
          Move
        </Button>
        <Button
          onClick={(e) =>
            openDialog({ action: "archive", item }, e.currentTarget)
          }
        >
          Move to Trash
        </Button>
      </Dropdown>
    );
  }
  function openDialog(value: ResourceDialog, trigger: HTMLElement) {
    returnFocus.current =
      trigger
        .closest(".dropdown")
        ?.querySelector<HTMLElement>("button.trigger") ?? trigger;
    setDialog(value);
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog) return;
    const form = event.currentTarget;
    const d = dialog;
    const originalRoute = location.hash;
    const kind = d.action === "create" ? d.kind : d.item.kind;
    const collection = kind === "folder" ? "folders" : "documents";
    const path = root + "/" + collection;
    let request: () => Promise<ResourceView>;
    if (d.action === "create") {
      request = () =>
        api(path, "POST", {
          account,
          body: { name: field(form, "name"), parentId: parent ?? "" },
        });
    } else {
      const itemPath = path + "/" + d.item.id;
      const revision = String(d.item.revision);
      if (d.action === "rename" || d.action === "move") {
        const body = {
          name: d.action === "rename" ? field(form, "name") : d.item.name,
          parentId:
            d.action === "move"
              ? field(form, "parentId")
              : (d.item.parentId ?? ""),
          revision,
        };
        request = () => api(itemPath, "PATCH", { account, body });
      } else
        request = () =>
          api(itemPath + "/" + d.action, "POST", {
            account,
            body: { revision },
          });
    }
    void run(
      request,
      (item) => {
        if (location.hash !== originalRoute) return;
        setDialog(null);
        if (d.action === "create" && kind === "document")
          location.hash = openItem(item);
        if (d.action === "archive" && resourceId === item.id)
          location.hash = url + "/documents";
        if (d.action === "recover") location.hash = openItem(item);
      },
      d.action === "archive"
        ? "Moved to Trash."
        : d.action === "recover"
          ? "Restored."
          : d.action === "create"
            ? kind === "document"
              ? "Document created."
              : "Folder created."
            : "Metadata saved.",
    );
  }
  const unavailable =
    (section === "folders" && !currentFolder) ||
    (section === "documents" && !!resourceId && !currentDocument) ||
    !["documents", "folders", "trash", "shared"].includes(section);
  let items = [
    ...(childFolders.get(parent) ?? []),
    ...documents.filter((doc) => doc.parentId === parent),
  ];
  if (shared) items = documents.filter((doc) => doc.creatorId !== account.id);
  if (trash)
    items = [
      ...(deleted.data?.folders ?? []),
      ...(deleted.data?.documents ?? []),
    ];
  const loading =
    query.isPending ||
    (trash && writable && deleted.isPending) ||
    (detailRequested && detail.isPending);
  if (error)
    return (
      <section className="identity-panel" role="alert">
        Unable to verify document access.{" "}
        <Button
          onClick={() =>
            void client.invalidateQueries({ queryKey: prefix(account) })
          }
        >
          Retry
        </Button>
        <Link href={url}>Workspace settings</Link>
      </section>
    );
  if (loading) return <p role="status">Loading documents…</p>;
  return (
    <section className="document-workspace workspace-detail">
      <div className="workspace-heading">
        <div>
          {!currentDocument && (
            <small className="eyebrow">Document workspace</small>
          )}
          <h2>{space.name}</h2>
        </div>
        <Link className="button" href={url}>
          Team settings
        </Link>
      </div>
      <div className="document-layout">
        <nav className="identity-panel" aria-label="Document navigation">
          <Link
            href={url + "/documents"}
            aria-current={
              section === "documents" && !resourceId ? "page" : undefined
            }
          >
            <FileText /> All folders and documents
          </Link>
          <Link
            href={url + "/shared"}
            aria-current={shared ? "page" : undefined}
          >
            Shared documents
          </Link>
          {writable && (
            <Link
              href={url + "/trash"}
              aria-current={trash ? "page" : undefined}
            >
              <Trash2 /> Trash
            </Link>
          )}
          <h3>Folders</h3>
          {folders.length ? folderTree(null) : <p>No folders yet.</p>}
        </nav>
        <section
          className={
            "identity-panel document-content" +
            (currentDocument ? " document-editor-panel" : "")
          }
        >
          <nav aria-label="Breadcrumb" className="document-breadcrumb">
            <Link href={url + "/documents"}>Documents</Link>
            {!trash &&
              !shared &&
              crumbs.map((folder) => (
                <span key={folder.id}>
                  <ChevronRight />
                  <Link href={folderLink(folder)}>{folder.name}</Link>
                </span>
              ))}
            {currentDocument && (
              <span>
                <ChevronRight />
                {currentDocument.name}
              </span>
            )}
          </nav>
          {!dialog && feedback}
          {unavailable || (trash && !writable) ? (
            <p role="alert">This resource is unavailable.</p>
          ) : (
            <>
              <div className="workspace-title">
                <h2 tabIndex={-1} ref={heading}>
                  {trash
                    ? "Trash"
                    : shared
                      ? "Shared documents"
                      : (currentDocument?.name ??
                        currentFolder?.name ??
                        "Documents")}
                </h2>
                {writable && !trash && !shared && !currentDocument && (
                  <div className="workspace-actions">
                    <Button
                      disabled={crumbs.length >= 8}
                      onClick={(e) =>
                        openDialog(
                          { action: "create", kind: "folder" },
                          e.currentTarget,
                        )
                      }
                    >
                      <Plus /> New folder
                    </Button>
                    <Button
                      className="primary"
                      onClick={(e) =>
                        openDialog(
                          { action: "create", kind: "document" },
                          e.currentTarget,
                        )
                      }
                    >
                      <Plus /> New document
                    </Button>
                  </div>
                )}
                {currentDocument && actions(currentDocument)}
                {currentFolder && actions(currentFolder)}
              </div>
              {writable && currentFolder && crumbs.length >= 8 && (
                <p>
                  Maximum folder depth reached. Documents can still be created
                  here.
                </p>
              )}
              {currentDocument ? (
                <>
                  <div className="document-attribution">
                    <p>
                      Document created by {author(currentDocument.creatorId)} on{" "}
                      {new Date(currentDocument.createdAt).toLocaleString()}
                    </p>
                    <p>
                      Last modified by {author(currentDocument.modifierId)} on{" "}
                      {new Date(currentDocument.updatedAt).toLocaleString()}
                    </p>
                  </div>
                  <Suspense
                    fallback={<p role="status">Loading document editor…</p>}
                  >
                    <DocumentEditor
                      key={`${account.id}:${account.sessionId}:${space.id}:${space.grantRevision}:${currentDocument.id}:${currentDocument.generation}`}
                      writable={writable}
                      workspaceId={space.id}
                      documentId={currentDocument.id}
                      generation={currentDocument.generation!}
                      grantRevision={space.grantRevision}
                      sessionId={account.sessionId}
                    />
                  </Suspense>
                </>
              ) : (
                <>
                  {trash && (
                    <p>
                      Restore archived resources to their original folder when
                      available.
                    </p>
                  )}
                  {shared && (
                    <p>Documents created by teammates in this workspace.</p>
                  )}
                  {!items.length && (
                    <div className="document-empty">
                      <Folder />
                      <h3>
                        {trash
                          ? "Trash is empty"
                          : "No documents or folders here"}
                      </h3>
                    </div>
                  )}
                  <ul className="resource-list">
                    {items.map((item) => (
                      <li key={item.kind + item.id}>
                        <div className="resource-info">
                          {item.kind === "folder" ? <Folder /> : <FileText />}
                          <div>
                            {trash ? (
                              <strong>{item.name}</strong>
                            ) : (
                              <Link href={openItem(item)}>{item.name}</Link>
                            )}
                            <small>
                              {item.kind === "folder" ? "Folder" : "Document"} ·{" "}
                              {trash ? "Archived" : "Modified"}{" "}
                              {new Date(
                                item.archivedAt ?? item.updatedAt,
                              ).toLocaleDateString()}
                            </small>
                            {shared && (
                              <small>Created by {author(item.creatorId)}</small>
                            )}
                          </div>
                        </div>
                        {actions(item)}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </section>
      </div>
      {dialog && (
        <Modal
          title={
            dialog.action === "create"
              ? "New " + dialog.kind
              : dialog.action === "archive"
                ? "Move to Trash?"
                : dialog.action === "recover"
                  ? "Restore resource?"
                  : dialog.action === "rename"
                    ? "Rename " + dialog.item.kind
                    : "Move " + dialog.item.kind
          }
          close={() => {
            if (!busy) setDialog(null);
          }}
        >
          <form className="workspace-form" onSubmit={submit}>
            {(dialog.action === "create" || dialog.action === "rename") && (
              <Input
                label="Name"
                name="name"
                required
                onInput={(event) => {
                  const input = event.currentTarget;
                  const length = [...input.value.normalize("NFC").trim()]
                    .length;
                  input.setCustomValidity(
                    length < 1 || length > 64
                      ? "Enter a name of 1–64 characters."
                      : "",
                  );
                }}
                defaultValue={
                  dialog.action === "rename" ? dialog.item.name : ""
                }
              />
            )}
            {dialog.action === "move" && (
              <Select
                label="Destination folder"
                name="parentId"
                defaultValue={dialog.item.parentId ?? ""}
              >
                <option value="">Workspace root</option>
                {moveOptions.map(({ folder, path }) => {
                  const invalid = path.some(
                    (ancestor) => ancestor.id === movedFolderId,
                  )
                    ? " (inside moved folder)"
                    : path.length + movingHeight > 8
                      ? " (depth limit)"
                      : "";
                  return (
                    <option
                      key={folder.id}
                      value={folder.id}
                      disabled={!!invalid}
                    >
                      {path.map((ancestor) => ancestor.name).join(" / ")}
                      {invalid}
                    </option>
                  );
                })}
              </Select>
            )}
            {dialog.action === "archive" && (
              <p>
                Move {dialog.item.name} to Trash?{" "}
                {dialog.item.kind === "folder"
                  ? "Folders must be empty, including archived children."
                  : "Any temporary editor content will be discarded."}
              </p>
            )}
            {dialog.action === "recover" && (
              <p>
                Restore {dialog.item.name} to {originalLocation(dialog.item)}?{" "}
                If the destination becomes unavailable, it will be restored to
                the workspace root.
              </p>
            )}
            {feedback}
            <div className="workspace-actions">
              <Button disabled={busy} onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" className="primary" disabled={busy}>
                {dialog.action === "create"
                  ? "Create"
                  : dialog.action === "recover"
                    ? "Restore"
                    : dialog.action === "archive"
                      ? "Move to Trash"
                      : "Save"}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
