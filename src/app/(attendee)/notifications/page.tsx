import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { getDb } from "@/infrastructure/db/client";
import { listNotifications } from "@/modules/notifications";
import { requireActorOrRedirect } from "../_lib/session";
import { NotificationList } from "./notification-list";

export const metadata: Metadata = { title: "Inbox", robots: { index: false } };

export default function NotificationsPage() {
  return (
    <div className="container-edge pt-28 md:pt-36">
      <p className="label text-graphite-400">Inbox</p>
      <h1 className="mt-3 font-display text-display-lg font-semibold">Notifications</h1>
      <Suspense fallback={<div aria-busy="true" className="mt-12 h-64 animate-pulse bg-graphite-900/40" />}>
        <Notifications />
      </Suspense>
    </div>
  );
}

async function Notifications() {
  await connection();
  const actor = await requireActorOrRedirect("/notifications");
  const items = await listNotifications(getDb(), actor);
  if (items.length === 0) {
    return (
      <div className="mt-12 max-w-xl border-t hairline py-16">
        <p className="font-display text-3xl font-semibold tracking-tight">Nothing yet.</p>
        <p className="mt-4 text-graphite-300">
          Join the waitlist for a sold-out session and you will hear here, in the app, if the organizer opens another one.
          No emails are sent.
        </p>
      </div>
    );
  }
  return (
    <NotificationList
      items={items.map((n) => ({ id: n.id, title: n.title, body: n.body, href: n.linkPath, createdAt: n.createdAt.toISOString(), read: n.readAt !== null }))}
    />
  );
}
