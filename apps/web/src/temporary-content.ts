const lossMessage =
  "Your temporary document edits will be lost when you leave. Continue?";

let dirty = false;

export function confirmTemporaryNavigation() {
  return !dirty || window.confirm(lossMessage);
}

export function warnAboutTemporaryContent() {
  dirty = true;
  function beforeUnload(event: BeforeUnloadEvent) {
    event.preventDefault();
    event.returnValue = "";
  }
  function click(event: MouseEvent) {
    if (
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const link = (event.target as Element | null)?.closest?.("a[href]");
    const href = link?.getAttribute("href");
    if (
      href?.startsWith("#/") &&
      href !== location.hash &&
      !confirmTemporaryNavigation()
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
  }
  window.addEventListener("beforeunload", beforeUnload);
  document.addEventListener("click", click, true);
  return () => {
    dirty = false;
    window.removeEventListener("beforeunload", beforeUnload);
    document.removeEventListener("click", click, true);
  };
}
