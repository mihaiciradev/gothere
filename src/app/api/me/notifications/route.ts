import { getDb } from "@/infrastructure/db/client";
import { listNotifications, unreadNotificationCount } from "@/modules/notifications";
import { json, route } from "../../_lib/http";
import { actorFrom } from "../../_lib/session";

/** The signed-in attendee's in-app notifications (own only) and the unread count. */
export const GET = route(async ({ request }) => {
  const actor = await actorFrom(request);
  const db = getDb();
  const [items, unread] = await Promise.all([listNotifications(db, actor), unreadNotificationCount(db, actor)]);
  return json({ unread, items });
});
