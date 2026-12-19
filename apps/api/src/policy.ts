type Role = "owner" | "administrator" | "editor" | "viewer";
type Grant = {
  accountId: string;
  workspaceId: string;
  active: boolean;
  archived: boolean;
  role: Role;
};
type Action = "read" | "edit" | "manage" | "own";
const allowed: Record<Action, Role[]> = {
  read: ["owner", "administrator", "editor", "viewer"],
  edit: ["owner", "administrator", "editor"],
  manage: ["owner", "administrator"],
  own: ["owner"],
};
// A future server-side scoped reader must supply the grant. No membership reader exists in P2.
export function allows(
  accountId: string,
  workspaceId: string,
  action: Action,
  grant?: Grant,
) {
  return (
    !!grant &&
    grant.active &&
    !grant.archived &&
    grant.accountId === accountId &&
    grant.workspaceId === workspaceId &&
    Object.hasOwn(allowed, action) &&
    allowed[action].includes(grant.role)
  );
}
