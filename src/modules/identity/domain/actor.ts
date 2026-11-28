/**
 * Platform roles. `platform_viewer` is the read-only reviewer: it sees the Control Center but cannot change
 * incidents, run agents, generate packages, simulate or decide approvals (ADR-0014).
 */
export const platformRoles = ["attendee", "platform_viewer", "platform_admin"] as const;
export type PlatformRole = (typeof platformRoles)[number];

/** The authenticated principal. Always resolved server-side from the session, never from client input. */
export type Actor = Readonly<{
  kind: "user";
  userId: string;
  email: string;
  platformRole: PlatformRole;
}>;

export function toPlatformRole(value: unknown): PlatformRole {
  return value === "platform_admin" || value === "platform_viewer" ? value : "attendee";
}

/** What a platform role may do in the Control Center: nothing, read, or read and operate. */
export type PlatformAccess = "none" | "read" | "operate";

export function platformAccessOf(role: PlatformRole): PlatformAccess {
  return role === "platform_admin" ? "operate" : role === "platform_viewer" ? "read" : "none";
}
