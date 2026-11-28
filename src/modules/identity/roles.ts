import { eq } from "drizzle-orm";
import type { DbExecutor } from "@/infrastructure/db/client";
import { users } from "@/infrastructure/db/schema";
import { AppError } from "@/shared/errors";
import { type PlatformAccess, platformAccessOf, toPlatformRole } from "./domain/actor";

/**
 * Platform roles are read from the database at the moment of use (a session's role can be stale, and approvals
 * re-check people who are not the current caller). Unknown users get NOT_FOUND; insufficient roles FORBIDDEN.
 */
async function platformAccessById(db: DbExecutor, userId: string): Promise<PlatformAccess> {
  const [row] = await db.select({ role: users.platformRole }).from(users).where(eq(users.id, userId));
  if (!row) throw new AppError("NOT_FOUND", "User not found.");
  return platformAccessOf(toPlatformRole(row.role));
}

/** Operate: platform administrators only (changes, agents, packages, simulations, approvals). */
export async function requirePlatformAdminById(db: DbExecutor, userId: string): Promise<void> {
  if ((await platformAccessById(db, userId)) !== "operate") {
    throw new AppError("FORBIDDEN", "Platform administrator access required.");
  }
}

/** Read: platform administrators and read-only reviewers. Returns what the caller may do. */
export async function requirePlatformReaderById(db: DbExecutor, userId: string): Promise<Exclude<PlatformAccess, "none">> {
  const access = await platformAccessById(db, userId);
  if (access === "none") throw new AppError("FORBIDDEN", "Platform access required.");
  return access;
}
