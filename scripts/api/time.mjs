// Kick-off times. Sources give a local date and time in the league's own clock; the app and structured data need an absolute time.
// Temporal (Node 26; Salah, 2026-12-17: "work on temporal") keeps the wall clock and the moment apart, so the offset is the one in force at
// the kick-off itself, daylight-saving days included.
import { instant } from "./dates.mjs";

/** The local date and "HH:MM" of an instant in an IANA time zone (UTC when the league names none).
 * @param {string | number | Date} iso
 * @param {string | null | undefined} tz
 * @returns {{ date: string, time: string }}
 */
export function local(iso, tz) {
  const z = instant(iso).toZonedDateTimeISO(tz || "UTC");
  return { date: z.toPlainDate().toString(), time: z.toPlainTime().toString({ smallestUnit: "minute" }) };
}

/** "2026-05-24T20:45:00+02:00" for a local kick-off in an IANA time zone, or null when the game has no time yet. A wall-clock time
 *  that a clock change skips or repeats is read the way calendars read it ("compatible": the later one when skipped, the earlier when
 *  repeated).
 * @param {string} date
 * @param {string | null | undefined} time
 * @param {string | null | undefined} tz
 * @returns {string | null}
 */
export function kickoff(date, time, tz) {
  if (!time || !tz) return null;
  const z = Temporal.PlainDateTime.from(`${date}T${time}`).toZonedDateTime(tz, { disambiguation: "compatible" });
  return `${z.toPlainDateTime().toString({ smallestUnit: "second" })}${z.offset}`;
}
