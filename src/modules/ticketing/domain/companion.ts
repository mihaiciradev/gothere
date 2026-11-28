/**
 * Living ticket: pure rules that turn a ticket, the event programme and the holder's bookings into a companion
 * view for a given instant (the database clock, or a labelled preview instant). No I/O, no clocks.
 */

export type Phase = "upcoming" | "event_day" | "live" | "ended";

export type Interval = Readonly<{ startsAt: Date; endsAt: Date }>;

export type TimelineItem = Interval &
  Readonly<{
    id: string;
    title: string;
    place: string;
    /** `booked`: an experience the holder has a ticket for; `programme`: open to every ticket holder. */
    source: "booked" | "programme";
    kind: string;
  }>;

export type TimeState = "past" | "now" | "next" | "later";
export type TimedItem<T> = Omit<T, "state" | "clashesWith"> & { state: TimeState; clashesWith: string[] };

const HOUR = 3_600_000;

/** Calendar date of an instant in an IANA time zone, as YYYY-MM-DD. */
export function localDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
}

/**
 * Where the holder is relative to the event. "event_day" is the calendar day of the opening in the event's time
 * zone before doors; "live" runs from the start until the end.
 */
export function phaseAt(now: Date, event: Interval & { timeZone: string }): Phase {
  if (now >= event.endsAt) return "ended";
  if (now >= event.startsAt) return "live";
  if (localDate(now, event.timeZone) === localDate(event.startsAt, event.timeZone)) return "event_day";
  return "upcoming";
}

/** Whole days and remaining hours until an instant (never negative). */
export function countdown(now: Date, to: Date): { days: number; hours: number } {
  const ms = Math.max(0, to.getTime() - now.getTime());
  return { days: Math.floor(ms / (24 * HOUR)), hours: Math.floor((ms % (24 * HOUR)) / HOUR) };
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.startsAt < b.endsAt && b.startsAt < a.endsAt;
}

/**
 * Marks every item past / now / next / later at `now` (the first not-yet-started item is "next"), and lists the
 * booked items each one clashes with, so the holder sees which programme slots they would miss.
 */
export function annotateTimeline<T extends TimelineItem>(items: readonly T[], now: Date): TimedItem<T>[] {
  const sorted = [...items].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.title.localeCompare(b.title));
  const booked = sorted.filter((i) => i.source === "booked");
  let nextAssigned = false;
  return sorted.map((item) => {
    let state: TimeState;
    if (item.endsAt <= now) state = "past";
    else if (item.startsAt <= now) state = "now";
    else if (!nextAssigned) {
      state = "next";
      nextAssigned = true;
    } else state = "later";
    const clashesWith = booked.filter((b) => b.id !== item.id && overlaps(b, item)).map((b) => b.title);
    return { ...item, state, clashesWith };
  });
}

/** Groups items by calendar day in the event's time zone, keeping order. */
export function groupByDay<T extends Interval>(items: readonly T[], timeZone: string): { day: string; items: T[] }[] {
  const groups: { day: string; items: T[] }[] = [];
  for (const item of items) {
    const day = localDate(item.startsAt, timeZone);
    const last = groups.at(-1);
    if (last?.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }
  return groups;
}

export type CompanionTip = { id: string; text: string };

/**
 * Deterministic, contextual help for the phase: every sentence is built from stored data, nothing is generated.
 */
export function tipsFor(
  phase: Phase,
  input: {
    nextForYou: { title: string; place: string; startsAt: Date } | null;
    /** Programme items playing at the moment (live phase). */
    onNow?: { title: string; place: string; endsAt: Date }[];
    gatesOpenAt: Date | null;
    hasEntryGuide: boolean;
    formatTime: (d: Date) => string;
  },
): CompanionTip[] {
  const tips: CompanionTip[] = [];
  if (phase === "upcoming") {
    tips.push({ id: "save", text: "Your QR code works offline once this page has loaded; take a screenshot as a backup." });
    if (input.hasEntryGuide) tips.push({ id: "entry", text: "Read the entry notes below before you travel." });
  }
  if (phase === "event_day" && input.gatesOpenAt) {
    tips.push({ id: "gates", text: `Gates open at ${input.formatTime(input.gatesOpenAt)}. Have this code ready at the entrance.` });
  }
  if (phase === "live" && input.onNow?.length) {
    const list = input.onNow.slice(0, 3).map((i) => `${i.title} (${i.place}, until ${input.formatTime(i.endsAt)})`).join("; ");
    tips.push({ id: "now", text: `On now: ${list}.` });
  }
  if ((phase === "event_day" || phase === "live") && input.nextForYou) {
    const n = input.nextForYou;
    tips.push({ id: "next", text: `Next for you: ${n.title} at ${n.place}, ${input.formatTime(n.startsAt)}. Aim to arrive ten minutes early.` });
  }
  if (phase === "ended") tips.push({ id: "thanks", text: "This event has ended. Your ticket stays here as a record." });
  return tips;
}
