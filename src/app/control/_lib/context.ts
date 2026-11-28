import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getDb } from "@/infrastructure/db/client";
import { type Actor, getActor, requirePlatformReaderById } from "@/modules/identity";
import { isAppError } from "@/shared/errors";

export type ControlContext = { actor: Actor; canOperate: boolean };

/**
 * Signed-in platform administrator or read-only reviewer, re-checked against the database. Signed-out visitors go
 * to sign-in; everyone else gets the not-found page and no data. `canOperate` only hides controls: every change is
 * re-authorized server-side as admin-only. Must run inside Suspense.
 */
export async function controlContext(returnTo: string): Promise<ControlContext> {
  const actor = await getActor(await headers());
  if (!actor) redirect(`/sign-in?next=${encodeURIComponent(returnTo)}`);
  try {
    const access = await requirePlatformReaderById(getDb(), actor.userId);
    return { actor, canOperate: access === "operate" };
  } catch (error) {
    if (isAppError(error) && (error.code === "FORBIDDEN" || error.code === "NOT_FOUND")) notFound();
    throw error;
  }
}

/** For pages that render no controls. */
export async function controlActor(returnTo: string): Promise<Actor> {
  return (await controlContext(returnTo)).actor;
}
