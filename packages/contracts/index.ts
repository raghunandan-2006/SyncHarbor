export type ProfileInput = { displayName: string; theme: string };
export type AccountView = ProfileInput & {
  id: string;
  email: string;
  revision: number;
  sessionId: string;
  csrf: string;
  expiresAt: string;
  idleUntil: string;
};
export type SessionView = {
  id: string;
  current: boolean;
  issuedAt: string;
  activeAt: string;
  expiresAt: string;
};
export type LoginInput = { email: string; password: string };
export type RegisterInput = LoginInput & { displayName: string };
export type PasswordInput = { currentPassword: string; newPassword: string };
export type Health = { status: "live" | "ready" };
export type ApiError = { code: string; message: string; requestId: string };
export type WorkspaceRole = "owner" | "administrator" | "editor" | "viewer";
export type InvitedRole = Exclude<WorkspaceRole, "owner">;
export type WorkspaceView = {
  id: string;
  name: string;
  revision: number;
  role: WorkspaceRole;
  archivedAt: string | null;
  grantRevision: number;
};
export type MemberView = {
  accountId: string;
  displayName: string;
  role: WorkspaceRole;
  revision: number;
};
export type InvitationView = {
  id: string;
  role: WorkspaceRole;
  expiresAt: string;
};
export type InvitationPreview = { name: string; role: WorkspaceRole };
