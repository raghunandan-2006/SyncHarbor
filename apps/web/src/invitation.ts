// Retain a bearer capability only in this page's memory while the user signs in.
let invitation = "";
export function readPath() {
  const path = location.hash.slice(2) || "home";
  if (path.startsWith("invite/")) {
    const token = path.slice("invite/".length);
    invitation = /^[\w-]{43}$/.test(token) ? token : "";
    history.replaceState(null, "", "#/invite");
    return "invite";
  }
  return path;
}
export const pendingInvitation = () => invitation;
export function clearInvitation() {
  invitation = "";
}
