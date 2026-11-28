import { getDb } from "@/infrastructure/db/client";
import { markNotificationsRead } from "@/modules/notifications";
import { json, readJson, route } from "../../../_lib/http";
import { actorFrom } from "../../../_lib/session";

/** Body: { ids: uuid[] } or { all: true }. Only the caller's own notifications change. */
export const POST = route(async ({ request }) => {
  const actor = await actorFrom(request);
  return json(await markNotificationsRead(getDb(), actor, await readJson(request)));
});
