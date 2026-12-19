import {
  Component,
  useLayoutEffect,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type ComponentProps,
} from "react";
import { AlertTriangle, Search, X } from "lucide-react";

// Windows WebKit skips implicit link tab stops in its default keyboard mode.
export function Link(props: ComponentProps<"a">) {
  return <a tabIndex={0} {...props} />;
}
export function Button({ className = "", ...props }: ComponentProps<"button">) {
  return <button type="button" className={"button " + className} {...props} />;
}
export function IconButton({
  label,
  children,
  ...props
}: { label: string } & ComponentProps<"button">) {
  return (
    <Button aria-label={label} {...props}>
      {children}
      <span className="tip" aria-hidden="true">
        {label}
      </span>
    </Button>
  );
}
export function Input({
  label,
  ...props
}: ComponentProps<"input"> & { label: string }) {
  return (
    <label className="field">
      <span className={props.type === "search" ? "sr-only" : ""}>{label}</span>
      {props.type === "search" && <Search />}
      <input {...props} />
    </label>
  );
}
export function Select({
  label,
  children,
  ...props
}: ComponentProps<"select"> & { label: string }) {
  return (
    <label className="select">
      {label}
      <select {...props}>{children}</select>
    </label>
  );
}
export function Modal({
  title,
  close,
  children,
  drawer = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector("input")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={drawer ? "drawer" : ""}
      aria-labelledby={id}
      onKeyDown={(event) => {
        if (
          event.key === "Escape" &&
          !event.defaultPrevented &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault();
          close();
        }
      }}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal-body">
        <div className="between">
          <h2 id={id}>{title}</h2>
          <IconButton label="Close" onClick={close}>
            <X />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Confirm({
  title,
  close,
  confirm,
  children,
}: {
  title: string;
  close: () => void;
  confirm: () => void;
  children: ReactNode;
}) {
  return (
    <Modal title={title} close={close}>
      <p>{children}</p>
      <div className="flex gap-2 justify-end">
        <Button onClick={close}>Cancel</Button>
        <Button className="primary" onClick={confirm}>
          Confirm
        </Button>
      </div>
    </Modal>
  );
}
export function Dropdown({
  label,
  trigger,
  children,
}: {
  label?: string;
  trigger: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    function outside(e: Event) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, []);
  return (
    <div
      className="dropdown"
      ref={root}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.preventDefault();
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        className="trigger"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {trigger}
      </button>
      {open && (
        <div
          className="popover"
          onClick={(e) => {
            if ((e.target as Element).closest("a")) {
              button.current?.focus();
              setOpen(false);
            }
          }}
        >
          {children}
        </div>
      )}
    </div>
  );
}
export function Tabs({
  labels,
  label,
  render,
}: {
  labels: string[];
  label: string;
  render: (index: number) => ReactNode;
}) {
  const [active, setActive] = useState(0);
  const id = useId();
  return (
    <>
      <div className="tabs" role="tablist" aria-label={label}>
        {labels.map((item, i) => (
          <button
            key={item}
            role="tab"
            id={id + i}
            aria-selected={active === i}
            aria-controls={id}
            tabIndex={active === i ? 0 : -1}
            onClick={() => setActive(i)}
            onKeyDown={(e) => {
              const keys: Record<string, number> = {
                ArrowRight: (i + 1) % labels.length,
                ArrowLeft: (i + labels.length - 1) % labels.length,
                Home: 0,
                End: labels.length - 1,
              };
              const next = keys[e.key];
              if (next !== undefined) {
                e.preventDefault();
                setActive(next);
                document.getElementById(id + next)?.focus();
              }
            }}
          >
            {item}
          </button>
        ))}
      </div>
      <div id={id} role="tabpanel" aria-labelledby={id + active} tabIndex={0}>
        {render(active)}
      </div>
    </>
  );
}
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
export function Skeleton() {
  return (
    <div role="status" className="skeleton">
      <span className="sr-only">Loading preview</span>
    </div>
  );
}
export function Failure({
  children,
  retry,
}: {
  children: ReactNode;
  retry: () => void;
}) {
  return (
    <div className="failure" role="alert">
      <AlertTriangle />
      {children}
      <Button onClick={retry}>Retry</Button>
    </div>
  );
}
export function Toast({ message }: { message: string }) {
  return (
    <div role="status" className="toast">
      {message}
    </div>
  );
}
export class Boundary extends Component<{ children: ReactNode }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? (
      <Failure retry={() => location.reload()}>Preview could not open.</Failure>
    ) : (
      this.props.children
    );
  }
}
