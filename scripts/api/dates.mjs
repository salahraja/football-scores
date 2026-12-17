// Days on the calendar, with Temporal (Node 26; Salah, 2026-12-17: "work on temporal"). A date here is "YYYY-MM-DD": a day, not a moment,
// so it is added to and compared as a day, never as midnight UTC in milliseconds.

if (typeof Temporal === "undefined") {
  throw new Error("golboard's build needs Node 26 or newer: it uses Temporal, which Node has built in from version 26");
}

/** The date `n` days after (or, for a negative `n`, before) `date`. */
export function addDays(date, n) {
  return Temporal.PlainDate.from(date).add({ days: n }).toString();
}

/** How many days apart two dates are, whichever comes first. */
export function daysApart(a, b) {
  return Math.abs(Temporal.PlainDate.from(a).until(Temporal.PlainDate.from(b), { largestUnit: "days" }).days);
}

/** The UTC day of a moment: an ISO string with its offset, epoch milliseconds, or a Date. */
export function utcDay(at) {
  return instant(at).toZonedDateTimeISO("UTC").toPlainDate().toString();
}

/** A moment from what the sources and our files hold: ISO with an offset, a bare "YYYY-MM-DDTHH:MM" (read as UTC, as the build
 *  always ran in UTC), a bare date (its UTC midnight), epoch milliseconds, or a Date. */
export function instant(at) {
  if (at instanceof Date) return Temporal.Instant.fromEpochMilliseconds(at.getTime());
  if (typeof at === "number") return Temporal.Instant.fromEpochMilliseconds(at);
  const s = String(at);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return Temporal.Instant.from(`${s}T00:00:00Z`);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) return Temporal.Instant.from(`${s}Z`);
  return Temporal.Instant.from(s);
}
