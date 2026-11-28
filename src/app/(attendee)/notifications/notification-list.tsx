"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

type Item = { id: string; title: string; body: string; href: string; createdAt: string; read: boolean };

const stamp = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" }).format(new Date(iso)) + " UTC";

async function markRead(body: { ids: string[] } | { all: true }) {
  await fetch("/api/me/notifications/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => undefined);
}

/** Opening a notification marks it read; links are app-relative paths written by the server. */
export function NotificationList({ items }: { items: Item[] }) {
  const router = useRouter();
  const [read, setRead] = useState(() => new Set(items.filter((i) => i.read).map((i) => i.id)));
  const unread = items.filter((i) => !read.has(i.id)).length;

  return (
    <div className="mt-10 max-w-2xl">
      <div className="flex items-center justify-between border-b hairline pb-4">
        <p className="text-sm text-graphite-300" aria-live="polite">
          {unread === 0 ? "All caught up." : `${unread} unread`}
        </p>
        {unread > 0 && (
          <button
            type="button"
            className="label text-offwhite hover:text-lime"
            onClick={async () => {
              setRead(new Set(items.map((i) => i.id)));
              await markRead({ all: true });
              router.refresh();
            }}
          >
            Mark all as read
          </button>
        )}
      </div>
      <ul className="divide-y divide-graphite-800">
        {items.map((item) => {
          const isRead = read.has(item.id);
          return (
            <li key={item.id} className="py-6">
              <article aria-labelledby={`n-${item.id}`}>
                <p className="flex items-center gap-3 label text-graphite-400">
                  {!isRead && (
                    <span className="flex items-center gap-1.5 text-lime">
                      <span aria-hidden className="size-1.5 rounded-full bg-lime" /> New
                    </span>
                  )}
                  <time dateTime={item.createdAt}>{stamp(item.createdAt)}</time>
                </p>
                <h2 id={`n-${item.id}`} className={`mt-2 font-display text-2xl font-semibold tracking-tight ${isRead ? "text-graphite-300" : ""}`}>
                  {item.title}
                </h2>
                <p className="mt-2 text-graphite-300">{item.body}</p>
                <Link
                  href={item.href}
                  className="mt-4 inline-flex items-center gap-4 bg-lime px-5 py-3 font-medium text-obsidian hover:bg-offwhite"
                  onClick={() => {
                    setRead((prev) => new Set(prev).add(item.id));
                    void markRead({ ids: [item.id] });
                  }}
                >
                  See the new session <span aria-hidden>→</span>
                </Link>
              </article>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
