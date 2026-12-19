// Apply the preference before CSS loads, including on a cold reload.
try {
  const saved = globalThis.localStorage.getItem("syncharbor.theme");
  if (saved === "light" || saved === "dark")
    globalThis.document.documentElement.dataset.theme = saved;
} catch {
  /* System colors work even when storage is unavailable. */
}
