import Link from "next/link";
import { formatDay, formatPrice, formatTime } from "@/components/format";
import { type TicketCompanion, groupByDay, tipsFor } from "@/modules/ticketing";

/**
 * The living ticket's companion: what is happening now, the holder's plan, the programme with clashes, bookable
 * experiences with live availability and the practical guide. Server-rendered from stored data only.
 */
export function Companion({ data, previewLinks }: { data: TicketCompanion; previewLinks: { label: string; href: string }[] | null }) {
  const { ticket, phase, timeline, booked, bookable, guide } = data;
  const tz = ticket.event.timeZone;
  const time = (d: Date) => formatTime(d, tz);
  const tips = tipsFor(phase, {
    nextForYou: data.nextForYou,
    onNow: timeline.filter((i) => i.source === "programme" && i.kind !== "gates" && i.state === "now"),
    gatesOpenAt: data.gatesOpenAt,
    hasEntryGuide: guide.some((g) => g.topic === "entry"),
    formatTime: time,
  });
  const allDays = groupByDay(timeline, tz);
  // During the event, days that are completely over collapse away.
  const days = phase === "live" ? allDays.filter((d) => d.items.some((i) => i.state !== "past")) : allDays;
  const hiddenDays = allDays.length - days.length;
  // Now/next markers only mean something on the day.
  const showNow = phase === "event_day" || phase === "live";

  return (
    <div className="space-y-10">
      <section aria-labelledby="companion-now" className="border border-violet/50 p-5">
        <p id="companion-now" className="flex items-center gap-2 label text-violet-soft">
          <span aria-hidden className={`size-1.5 rounded-full bg-violet ${phase === "live" ? "animate-live" : ""}`} />
          Living ticket · {phaseLabel[phase]}
        </p>
        <p className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight">
          {phase === "upcoming" && `${data.countdown.days} days to go`}
          {phase === "event_day" && "Today’s the day"}
          {phase === "live" && "You’re at the festival"}
          {phase === "ended" && "See you next time"}
        </p>
        <p className="mt-1 text-sm text-graphite-300">
          {phase === "upcoming" && `Opens ${formatDay(ticket.event.startsAt, tz)} at ${time(ticket.event.startsAt)} · ${ticket.event.venueName}, ${ticket.event.city}`}
          {phase === "event_day" && `Opens at ${time(ticket.event.startsAt)} · ${ticket.event.venueName}`}
          {phase === "live" && `Until ${formatDay(ticket.event.endsAt, tz)}, ${time(ticket.event.endsAt)}`}
          {phase === "ended" && `${ticket.event.title} has finished.`}
        </p>
        {tips.length > 0 && (
          <ul className="mt-4 space-y-2 border-t hairline pt-4 text-sm">
            {tips.map((tip) => (
              <li key={tip.id} className="flex gap-3">
                <span aria-hidden className="mt-2 size-1 shrink-0 bg-lime" />
                {tip.text}
              </li>
            ))}
          </ul>
        )}
        {data.preview && (
          <p className="mt-4 border-t border-dashed border-violet-soft pt-3 label text-violet-soft">
            Preview · shown as of {formatDay(data.now, tz)}, {time(data.now)} (event time). Nothing is booked or changed by previewing.
          </p>
        )}
      </section>

      <section aria-labelledby="my-plan">
        <h2 id="my-plan" className="label text-graphite-400">Your plan</h2>
        {booked.length === 0 ? (
          <p className="mt-3 text-sm text-graphite-300">No experiences booked yet. Add one below; your admission already covers the programme.</p>
        ) : (
          <ul className="mt-3 divide-y divide-graphite-800 border-y hairline">
            {booked.map((b) => (
              <li key={b.id} className="flex items-baseline justify-between gap-4 py-3">
                <span>
                  <span className="font-medium">{b.title}</span>
                  <span className="block text-sm text-graphite-300">{b.place}{b.tickets > 1 ? ` · ${b.tickets} tickets` : ""}</span>
                </span>
                <span className="tabular shrink-0 text-right text-sm">
                  {formatDay(b.startsAt, tz)}
                  <span className="block text-graphite-300">{time(b.startsAt)}–{time(b.endsAt)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {days.length > 0 && (
        <section aria-labelledby="schedule">
          <h2 id="schedule" className="label text-graphite-400">Programme</h2>
          {hiddenDays > 0 && <p className="mt-1 text-sm text-graphite-400">{hiddenDays === 1 ? "One earlier day" : `${hiddenDays} earlier days`} hidden.</p>}
          <div className="mt-3 space-y-6">
            {days.map((day) => (
              <div key={day.day}>
                <h3 className="font-display text-lg font-semibold tracking-tight">{formatDay(day.items[0]!.startsAt, tz)}</h3>
                <ol className="mt-2 border-l border-graphite-700">
                  {day.items.map((item) => (
                    <li
                      key={`${item.source}-${item.id}`}
                      className={`relative py-2 pl-5 ${item.state === "past" ? "text-graphite-400" : ""}`}
                      aria-current={item.state === "now" ? "true" : undefined}
                    >
                      <span
                        aria-hidden
                        className={`absolute top-3.5 -left-[4.5px] size-2 rounded-full ${item.source === "booked" ? "bg-lime" : item.state === "now" ? "bg-violet" : "bg-graphite-600"}`}
                      />
                      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <span className="tabular w-24 shrink-0 text-sm text-graphite-300">
                          {time(item.startsAt)}–{time(item.endsAt)}
                        </span>
                        <span className={item.source === "booked" ? "font-medium text-lime" : "font-medium"}>{item.title}</span>
                        {showNow && item.state === "now" && <span className="label text-violet-soft">Now</span>}
                        {showNow && item.state === "next" && <span className="label text-lime">Next</span>}
                        {item.source === "booked" && <span className="label text-graphite-300">Booked</span>}
                      </p>
                      <p className="pl-0 text-sm text-graphite-400 sm:pl-27">
                        {item.place}
                        {item.source === "programme" && item.clashesWith.length > 0 && (
                          <span className="text-warning"> · overlaps your {item.clashesWith.join(", ")}</span>
                        )}
                      </p>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </section>
      )}

      {bookable.length > 0 && (
        <section aria-labelledby="add-experiences">
          <h2 id="add-experiences" className="label text-graphite-400">Experiences at this event</h2>
          <ul className="mt-3 grid gap-3">
            {bookable.map((exp) => (
              <li key={exp.id} className="border hairline p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="font-medium">{exp.title}</p>
                    <p className="text-sm text-graphite-300">
                      {formatDay(exp.startsAt, tz)}, {time(exp.startsAt)} · {exp.location}
                    </p>
                  </div>
                  <p className="shrink-0 text-right text-sm">
                    {exp.priceMinor !== null && exp.currency ? formatPrice(exp.priceMinor, exp.currency) : ""}
                    <span className={`block label ${exp.booked ? "text-lime" : exp.soldOut ? "text-graphite-400" : exp.available <= 10 ? "text-warning" : "text-graphite-300"}`}>
                      {exp.booked ? "Booked" : exp.soldOut ? "Sold out" : `${exp.available} left`}
                    </span>
                  </p>
                </div>
                {!exp.booked && exp.clashesWith.length > 0 && (
                  <p className="mt-2 text-sm text-warning">Overlaps your {exp.clashesWith.join(", ")}.</p>
                )}
                {!exp.booked && (
                  <Link href={`/events/${ticket.event.slug}#experience-${exp.slug}`} className="mt-3 inline-block label text-offwhite hover:text-lime">
                    {exp.soldOut ? "Join the waitlist →" : "Book →"}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {guide.length > 0 && (
        <section aria-labelledby="guide">
          <h2 id="guide" className="label text-graphite-400">On the day</h2>
          <div className="mt-3 divide-y divide-graphite-800 border-y hairline">
            {guide.map((g) => (
              <details key={g.topic} className="group py-3" open={g.topic === "entry"}>
                <summary className="flex cursor-pointer list-none items-center justify-between font-medium">
                  {g.title}
                  <span aria-hidden className="text-graphite-400 group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2 text-sm text-graphite-300">{g.body}</p>
              </details>
            ))}
          </div>
          <p className="mt-3 text-sm text-graphite-400">
            Something else? <Link href="/discover" className="text-offwhite underline-offset-4 hover:underline">Ask the concierge</Link>.
          </p>
        </section>
      )}

      {previewLinks && (
        <nav aria-label="Demonstration previews" className="border border-dashed border-graphite-600 p-4">
          <p className="label text-graphite-300">Demo · preview this ticket on</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {previewLinks.map((link) => (
              <li key={link.label}>
                <Link href={link.href} className="inline-block border border-graphite-600 px-3 py-1.5 text-sm hover:border-lime hover:text-lime">
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}

const phaseLabel = { upcoming: "before the event", event_day: "event day", live: "live", ended: "after the event" } as const;
