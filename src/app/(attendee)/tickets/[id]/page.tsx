import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import QRCode from "qrcode";
import { Suspense } from "react";
import { formatDateRange, formatDay, formatTime } from "@/components/format";
import { Photo } from "@/components/media/photo";
import { getDb } from "@/infrastructure/db/client";
import { serverEnv } from "@/infrastructure/env";
import { type TicketCompanion, getTicketCompanion } from "@/modules/ticketing";
import { isAppError } from "@/shared/errors";
import { requireActorOrRedirect } from "../../_lib/session";
import { Companion } from "./companion";

export const metadata: Metadata = { title: "Ticket", robots: { index: false } };

type Params = Promise<{ id: string }>;
type Search = Promise<{ at?: string | string[] }>;

export default function TicketPage({ params, searchParams }: { params: Params; searchParams: Search }) {
  return (
    <div className="container-edge pt-24 md:pt-32">
      <Suspense fallback={<div aria-busy="true" className="mx-auto h-[80vh] max-w-5xl animate-pulse bg-graphite-900/40" />}>
        <Ticket params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** Demonstration instants for the companion (outside production): the morning of day one, during a booking, after. */
function previewLinks(data: TicketCompanion): { label: string; href: string }[] | null {
  if (serverEnv().APP_ENV === "production") return null;
  const { event } = data.ticket;
  const base = `/tickets/${data.ticket.id}`;
  const at = (d: Date) => `${base}?at=${encodeURIComponent(d.toISOString())}`;
  const firstBooked = data.booked[0];
  const live = firstBooked ? new Date(firstBooked.startsAt.getTime() - 45 * 60_000) : new Date(event.startsAt.getTime() + 3 * 3_600_000);
  return [
    { label: "Today (live clock)", href: base },
    { label: `Opening day, ${formatTime(new Date(event.startsAt.getTime() - 2 * 3_600_000), event.timeZone)}`, href: at(new Date(event.startsAt.getTime() - 2 * 3_600_000)) },
    { label: `${formatDay(live, event.timeZone)}, ${formatTime(live, event.timeZone)}`, href: at(live) },
    { label: "After the event", href: at(new Date(event.endsAt.getTime() + 3_600_000)) },
  ];
}

/** Rendered on the server as an SVG data URI: no client code, nothing to tamper with in the page. */
async function qrDataUri(code: string): Promise<string> {
  const svg = await QRCode.toString(code, {
    type: "svg",
    errorCorrectionLevel: "M",
    margin: 0,
    color: { dark: "#101010", light: "#F5F5F0" },
  });
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

const statusCopy = { valid: "Valid", checked_in: "Used", void: "Void" } as const;

async function Ticket({ params, searchParams }: { params: Params; searchParams: Search }) {
  await connection();
  const { id } = await params;
  const { at } = await searchParams;
  const actor = await requireActorOrRedirect(`/tickets/${id}`);
  const companion = await getTicketCompanion(getDb(), actor, id, { previewAt: typeof at === "string" ? at : undefined }).catch((error: unknown) => {
    if (isAppError(error) && error.code === "NOT_FOUND") notFound();
    throw error;
  });
  const { ticket } = companion;
  const { event } = ticket;
  const tz = event.timeZone;
  const qr = await qrDataUri(ticket.code);

  return (
    <div className="mx-auto grid max-w-5xl gap-10 md:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] md:gap-14">
      <div className="md:sticky md:top-28 md:self-start">
      <Link href="/tickets" className="label text-graphite-400 hover:text-offwhite">
        ← All tickets
      </Link>

      <article aria-labelledby="ticket-title" className="mt-6 overflow-hidden bg-offwhite text-obsidian">
        <div className="relative aspect-[16/9]">
          <Photo src={event.heroImageUrl} alt="" sizes="448px" fill priority credit={event.heroImageCredit} creditPosition="inside-top" />
          <div className="absolute inset-0 scrim-bottom" />
          <div className="absolute inset-x-0 bottom-0 p-5">
            <p className="label text-graphite-300">{ticket.kind === "experience" ? "Experience" : "Admission"}</p>
            <h1 id="ticket-title" className="mt-1 font-display text-3xl font-semibold leading-[0.95] tracking-tight text-offwhite">
              {event.title}
            </h1>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 p-5">
          <div className="col-span-2">
            <dt className="label text-graphite-500">Ticket</dt>
            <dd className="mt-1 font-display text-xl font-semibold tracking-tight">{ticket.itemName}</dd>
          </div>
          <div>
            <dt className="label text-graphite-500">{ticket.experienceStartsAt ? "Session" : "Dates"}</dt>
            <dd className="mt-1 text-sm">
              {ticket.experienceStartsAt
                ? `${formatDay(ticket.experienceStartsAt, tz)}, ${formatTime(ticket.experienceStartsAt, tz)}`
                : formatDateRange(event.startsAt, event.endsAt, tz)}
            </dd>
          </div>
          <div>
            <dt className="label text-graphite-500">Where</dt>
            <dd className="mt-1 text-sm">{ticket.experienceLocation ?? `${event.venueName}, ${event.city}`}</dd>
          </div>
          <div>
            <dt className="label text-graphite-500">Holder</dt>
            <dd className="mt-1 text-sm">{ticket.holderName}</dd>
          </div>
          <div>
            <dt className="label text-graphite-500">Status</dt>
            <dd className={`mt-1 text-sm font-medium ${ticket.status === "valid" ? "text-obsidian" : "text-graphite-500"}`}>
              {statusCopy[ticket.status]}
            </dd>
          </div>
        </dl>

        <div aria-hidden className="relative mx-5 border-t-2 border-dashed border-graphite-200">
          <span className="absolute -top-3 -left-8 size-6 rounded-full bg-obsidian" />
          <span className="absolute -top-3 -right-8 size-6 rounded-full bg-obsidian" />
        </div>

        <div className="p-5 pt-6 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- server-generated SVG data URI */}
          <img src={qr} alt={`QR code for ticket ${ticket.code}`} className="mx-auto aspect-square w-3/4 max-w-64" />
          <p className="tabular mt-5 font-mono text-lg tracking-[0.12em]">{ticket.code}</p>
          <p className="mt-3 text-xs text-graphite-500">
            Display only — entry scanning and validation are not part of this prototype.
          </p>
        </div>
      </article>

      </div>

      <Companion data={companion} previewLinks={previewLinks(companion)} />
    </div>
  );
}
