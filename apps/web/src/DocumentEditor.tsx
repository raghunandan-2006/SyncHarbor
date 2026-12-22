import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { Editor, EditorContent, useEditorState } from "@tiptap/react";
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  List,
  ListOrdered,
  ListTodo,
  Quote,
  CodeXml,
  Link2,
  Unlink,
  Undo2,
  Redo2,
  Pilcrow,
  Heading2,
  Heading3,
  Heading4,
} from "lucide-react";
import {
  clipboardLimit,
  collaborativeExtensions,
  bodyUndoManager,
  safeLink,
} from "@syncharbor/editor";
import { Button, Input, Modal } from "./ui";
import { cleanClipboardHTML } from "./editor-paste";
import { warnAboutTemporaryContent } from "./temporary-content";
import {
  CollaborationProvider,
  type CollaborationStatus,
} from "./collaboration";
import type { Join } from "@syncharbor/contracts/collaboration";
import "./editor.css";

const limitMessage =
  "This content exceeds the supported size, structure, or formatting limits.";

function FormattingControls({
  editor,
  openLink,
}: {
  editor: Editor;
  openLink: () => void;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      paragraph: current.isActive("paragraph"),
      heading2: current.isActive("heading", { level: 2 }),
      heading3: current.isActive("heading", { level: 3 }),
      heading4: current.isActive("heading", { level: 4 }),
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      underline: current.isActive("underline"),
      strike: current.isActive("strike"),
      bulletList: current.isActive("bulletList"),
      orderedList: current.isActive("orderedList"),
      taskList: current.isActive("taskList"),
      blockquote: current.isActive("blockquote"),
      codeBlock: current.isActive("codeBlock"),
      link: current.isActive("link"),
    }),
  });
  const manager = bodyUndoManager(editor);
  const subscribe = useCallback(
    (changed: () => void) => {
      manager.on("stack-item-added", changed);
      manager.on("stack-item-popped", changed);
      manager.on("stack-cleared", changed);
      manager.on("stack-item-updated", changed);
      return () => {
        manager.off("stack-item-added", changed);
        manager.off("stack-item-popped", changed);
        manager.off("stack-cleared", changed);
        manager.off("stack-item-updated", changed);
      };
    },
    [manager],
  );
  // A Yjs undo stack can change after the ProseMirror transaction event.
  const canUndo = useSyncExternalStore(
    subscribe,
    () => manager.undoStack.length > 0,
  );
  const canRedo = useSyncExternalStore(
    subscribe,
    () => manager.redoStack.length > 0,
  );
  function formattingChain() {
    const chain = editor.chain().focus();
    const { selection, doc } = editor.state;
    // A whole-document selection sits outside the outer block. Move its
    // endpoints into text so a subsequent list/quote lift can succeed.
    if (selection.from === 0 && selection.to === doc.content.size)
      return chain.setTextSelection({ from: 0, to: doc.content.size });
    return chain;
  }
  const controls = [
    {
      label: "Paragraph",
      icon: Pilcrow,
      active: state.paragraph,
      run: () => formattingChain().setParagraph().run(),
    },
    {
      label: "Heading 2",
      icon: Heading2,
      active: state.heading2,
      run: () => formattingChain().toggleHeading({ level: 2 }).run(),
    },
    {
      label: "Heading 3",
      icon: Heading3,
      active: state.heading3,
      run: () => formattingChain().toggleHeading({ level: 3 }).run(),
    },
    {
      label: "Heading 4",
      icon: Heading4,
      active: state.heading4,
      run: () => formattingChain().toggleHeading({ level: 4 }).run(),
    },
    {
      label: "Bold",
      icon: Bold,
      active: state.bold,
      disabled: state.codeBlock,
      run: () => formattingChain().toggleBold().run(),
    },
    {
      label: "Italic",
      icon: Italic,
      active: state.italic,
      disabled: state.codeBlock,
      run: () => formattingChain().toggleItalic().run(),
    },
    {
      label: "Underline",
      icon: Underline,
      active: state.underline,
      disabled: state.codeBlock,
      run: () => formattingChain().toggleUnderline().run(),
    },
    {
      label: "Strikethrough",
      icon: Strikethrough,
      active: state.strike,
      disabled: state.codeBlock,
      run: () => formattingChain().toggleStrike().run(),
    },
    {
      label: "Bullet list",
      icon: List,
      active: state.bulletList,
      run: () => formattingChain().toggleBulletList().run(),
    },
    {
      label: "Numbered list",
      icon: ListOrdered,
      active: state.orderedList,
      run: () => formattingChain().toggleOrderedList().run(),
    },
    {
      label: "Task list",
      icon: ListTodo,
      active: state.taskList,
      run: () => formattingChain().toggleTaskList().run(),
    },
    {
      label: "Blockquote",
      icon: Quote,
      active: state.blockquote,
      run: () => formattingChain().toggleBlockquote().run(),
    },
    {
      label: "Code block",
      icon: CodeXml,
      active: state.codeBlock,
      run: () => formattingChain().toggleCodeBlock().run(),
    },
    {
      label: "Insert or edit link",
      icon: Link2,
      active: state.link,
      disabled: state.codeBlock,
      run: openLink,
    },
    {
      label: "Remove link",
      icon: Unlink,
      disabled: !state.link,
      run: () =>
        editor.chain().focus().extendMarkRange("link").unsetLink().run(),
    },
    {
      label: "Undo",
      icon: Undo2,
      disabled: !canUndo,
      run: () => editor.chain().focus().undo().run(),
    },
    {
      label: "Redo",
      icon: Redo2,
      disabled: !canRedo,
      run: () => editor.chain().focus().redo().run(),
    },
  ];
  return (
    <div
      className="formatting-toolbar"
      role="toolbar"
      aria-label="Document formatting"
      onKeyDown={(event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
          return;
        const buttons = [
          ...event.currentTarget.querySelectorAll<HTMLButtonElement>(
            "button:not(:disabled)",
          ),
        ];
        const index = buttons.indexOf(
          document.activeElement as HTMLButtonElement,
        );
        const next =
          event.key === "Home"
            ? 0
            : event.key === "End"
              ? buttons.length - 1
              : (index +
                  (event.key === "ArrowRight" ? 1 : -1) +
                  buttons.length) %
                buttons.length;
        event.preventDefault();
        buttons[next]?.focus();
      }}
    >
      {controls.map(({ label, icon: Icon, active, disabled, run }) => (
        <Button
          key={label}
          className="format-button"
          aria-label={label}
          title={label}
          aria-pressed={active}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={run}
        >
          <Icon aria-hidden="true" />
        </Button>
      ))}
    </div>
  );
}

export default function DocumentEditor({
  writable,
  workspaceId,
  documentId,
  generation,
  grantRevision,
  sessionId,
}: { writable: boolean } & Omit<Join, "epoch">) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<CollaborationStatus>("Connecting");
  const [editable, setEditable] = useState(false);
  const providerRef = useRef<CollaborationProvider | null>(null);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkError, setLinkError] = useState("");
  useEffect(() => {
    let instance: Editor | undefined;
    let stopWarning: (() => void) | undefined;
    function dispose() {
      stopWarning?.();
      stopWarning = undefined;
      instance?.destroy();
      provider?.destroy();
      providerRef.current = null;
    }
    const rejected = () => setError(limitMessage);
    function createEditor(canEdit: boolean) {
      try {
        instance = new Editor({
          extensions: collaborativeExtensions(provider.doc, rejected),
          editable: canEdit,
          enableContentCheck: true,
          onContentError: ({ disableCollaboration }) => {
            disableCollaboration();
            setFailed(true);
            queueMicrotask(dispose);
          },
          editorProps: {
            attributes: {
              role: "textbox",
              "aria-label": "Document content",
              "aria-multiline": "true",
              "aria-readonly": canEdit ? "false" : "true",
              tabindex: "0",
              "aria-describedby": "temporary-editor-status",
              ...(writable ? { "aria-placeholder": "Start writing…" } : {}),
            },
            handleDOMEvents: {
              paste: (_view, event) => {
                const data = event.clipboardData;
                if (!data) return false;
                if (
                  data.files.length ||
                  data.getData("text/html").length > clipboardLimit ||
                  data.getData("text/plain").length > clipboardLimit
                ) {
                  event.preventDefault();
                  rejected();
                  return true;
                }
                return false;
              },
            },
            transformPastedHTML: (html) => cleanClipboardHTML(html, rejected),
            transformPastedText: (value) => {
              if (value.length <= clipboardLimit) return value;
              rejected();
              return "";
            },
            handleDrop: (_view, event) => !!event.dataTransfer?.files.length,
            handleKeyDown: (_view, event) => {
              if (
                instance?.isEditable &&
                !instance?.isActive("codeBlock") &&
                !event.isComposing &&
                (event.ctrlKey || event.metaKey) &&
                event.key.toLowerCase() === "k"
              ) {
                setLinkError("");
                setLinkOpen(true);
                return true;
              }
              return false;
            },
          },
        });
        instance.on("update", () => {
          setError("");
        });
        setEditor(instance);
      } catch {
        dispose();
        setFailed(true);
      }
    }
    const provider = new CollaborationProvider(
      { workspaceId, documentId, generation, grantRevision, sessionId },
      (next, canEdit) => {
        setStatus(next);
        setEditable(canEdit && writable);
        if (next === "Access revoked") {
          dispose();
          setEditor(null);
          return;
        }
        if (next === "Temporary collaboration active" && !instance)
          createEditor(canEdit && writable);
        if (
          instance &&
          !instance.isDestroyed &&
          instance.isEditable !== (canEdit && writable)
        ) {
          instance.setEditable(canEdit && writable, false);
          instance.view.dom.setAttribute(
            "aria-readonly",
            String(!(canEdit && writable)),
          );
        }
        if (!canEdit) setLinkOpen(false);
      },
      () => {
        if (!stopWarning) {
          stopWarning = warnAboutTemporaryContent();
          setDirty(true);
        }
      },
    );
    providerRef.current = provider;
    return dispose;
  }, [
    writable,
    attempt,
    workspaceId,
    documentId,
    generation,
    grantRevision,
    sessionId,
  ]);
  function openLink() {
    setLinkError("");
    setLinkOpen(true);
  }
  function closeLink() {
    setLinkOpen(false);
    editor?.commands.focus();
  }
  function insertLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !editor.isEditable) return;
    const href = String(new FormData(event.currentTarget).get("href") ?? "");
    if (!safeLink(href)) {
      setLinkError("Enter an absolute HTTP or HTTPS URL without credentials.");
      return;
    }
    if (editor.state.selection.empty && !editor.isActive("link"))
      editor
        .chain()
        .focus()
        .insertContent({
          type: "text",
          text: href,
          marks: [{ type: "link", attrs: { href } }],
        })
        .run();
    else editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
    closeLink();
  }
  if (failed)
    return (
      <section role="alert" className="editor-failure">
        Unable to initialize the document editor. Temporary content may have
        been lost.
        <Button
          onClick={() => {
            setEditor(null);
            setDirty(false);
            setFailed(false);
            setError("");
            setAttempt(attempt + 1);
          }}
        >
          Retry editor
        </Button>
      </section>
    );
  return (
    <section className="live-editor" aria-label="Rich-text editor">
      <div className="editor-status" id="temporary-editor-status" role="status">
        <strong>{status}</strong>
        {status === "Temporary collaboration active" && (
          <span>
            {!writable
              ? "Read only"
              : dirty
                ? "Unsaved · temporary content"
                : "Temporary content"}
          </span>
        )}
        <span>
          Content is temporary. Room eviction or a server restart can erase it.
          Changes are unsaved.
        </span>
        {status === "Disconnected" && (
          <Button onClick={() => providerRef.current?.reconnect()}>
            Reconnect
          </Button>
        )}
        {status === "Temporary state lost or unavailable" && (
          <span>
            Existing temporary edits may remain in this tab. Reopen the document
            to start a new session.
          </span>
        )}
      </div>
      {editor && editable && (
        <FormattingControls editor={editor} openLink={openLink} />
      )}
      {editor && (
        <div className="editor-paper">
          <EditorContent editor={editor} />
        </div>
      )}
      {error && (
        <p className="identity-error" role="alert">
          {error}
        </p>
      )}
      {editable && (
        <small className="editor-hint">
          Ctrl/⌘ + B, I, U for formatting · Ctrl/⌘ + K for links · Ctrl/⌘ + Z to
          undo
        </small>
      )}
      {linkOpen && editable && editor && (
        <Modal title="Insert or edit link" close={closeLink}>
          <form className="workspace-form" onSubmit={insertLink}>
            <Input
              label="Link URL"
              name="href"
              maxLength={2048}
              required
              defaultValue={editor.getAttributes("link").href ?? ""}
              placeholder="https://example.invalid"
            />
            {linkError && (
              <p role="alert" className="identity-error">
                {linkError}
              </p>
            )}
            <div className="workspace-actions">
              <Button onClick={closeLink}>Cancel</Button>
              <Button type="submit" className="primary">
                Apply link
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
