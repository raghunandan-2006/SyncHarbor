import { test, expect } from "vitest";
import { allows, managesRole } from "../../apps/api/dist/policy.js";
test("workspace policy denies absent, foreign, removed and archived grants even for owners", () => {
  const grant = {
    accountId: "self",
    workspaceId: "lab",
    role: "owner" as const,
    active: true,
    archived: false,
  };
  for (const value of [
    undefined,
    { ...grant, accountId: "other" },
    { ...grant, workspaceId: "studio" },
    { ...grant, active: false },
    { ...grant, archived: true },
  ])
    expect(allows("self", "lab", "read", value)).toBe(false);
});
test("role ceilings are cumulative for active grants only", () => {
  for (const [i, role] of (
    ["viewer", "editor", "administrator", "owner"] as const
  ).entries())
    for (const [j, action] of (
      ["read", "edit", "manage", "own"] as const
    ).entries())
      expect(
        allows("self", "lab", action, {
          accountId: "self",
          workspaceId: "lab",
          active: true,
          archived: false,
          role,
        }),
      ).toBe(i >= j);
});
test("management target matrix denies ownership and administrator escalation", () => {
  const roles = ["owner", "administrator", "editor", "viewer"] as const;
  for (const actor of roles)
    for (const target of roles)
      expect(managesRole(actor, target)).toBe(
        target !== "owner" &&
          (actor === "owner" ||
            (actor === "administrator" &&
              (target === "editor" || target === "viewer"))),
      );
});
