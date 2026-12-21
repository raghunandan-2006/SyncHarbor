import type { WorkspaceRole as Role } from "@syncharbor/contracts";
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
// The scoped reader supplies a live grant under the workspace fence.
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

export function managesRole(actor: Role, target: Role) {
  return (
    target !== "owner" &&
    (actor === "owner" ||
      (actor === "administrator" &&
        (target === "editor" || target === "viewer")))
  );
}
