/** Notification text, built only from stored facts (no AI). Dates in the event's own time zone. */
export type NewSessionFacts = {
  experienceTitle: string;
  sourceItemName: string;
  eventTitle: string;
  startsAt: Date;
  timeZone: string;
  location: string | null;
  priceMinor: number;
  currency: string;
  capacity: number;
};

const money = (minor: number, currency: string) =>
  new Intl.NumberFormat("en-IE", { style: "currency", currency, minimumFractionDigits: minor % 100 === 0 ? 0 : 2 }).format(minor / 100);

export function newSessionNotification(f: NewSessionFacts): { title: string; body: string } {
  const when = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: f.timeZone }).format(f.startsAt);
  return {
    title: `New session on sale: ${f.experienceTitle}`.slice(0, 160),
    body: [
      `You joined the waitlist for ${f.sourceItemName} at ${f.eventTitle}.`,
      `The organizer has opened a new session: ${when}${f.location ? `, ${f.location}` : ""}, ${money(f.priceMinor, f.currency)}, ${f.capacity} places.`,
      "Places are not held for you; first come, first served.",
    ].join(" ").slice(0, 600),
  };
}
