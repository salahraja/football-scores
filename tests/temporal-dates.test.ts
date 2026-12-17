import { describe, expect, it } from "vitest";
import { kickoff, local } from "../scripts/api/time.mjs";
import { addDays, daysApart, utcDay } from "../scripts/api/dates.mjs";

// Salah, 2026-12-17: "work on temporal". Temporal (in Node 26, and in every browser engine since Safari 27.3) keeps a day on the calendar
// apart from a moment in time, so the build stops doing calendar sums in milliseconds.

describe("kick-off times in the league's own clock", () => {
  it("take the offset in force at the kick-off itself, on a daylight-saving day too", () => {
    // New York moves to daylight time at 02:00 on 8 March 2026: a 03:30 kick-off is already at −04:00. Reading the offset at
    // "03:30 UTC" (as the old code did) landed before the switch and gave −05:00, an hour out.
    expect(kickoff("2026-03-08", "03:30", "America/New_York")).toBe("2026-03-08T03:30:00-04:00");
    expect(kickoff("2026-11-01", "01:30", "America/New_York")).toBe("2026-11-01T01:30:00-04:00");
  });
  it("on ordinary days", () => {
    expect(kickoff("2026-05-24", "20:45", "Europe/Madrid")).toBe("2026-05-24T20:45:00+02:00");
    expect(kickoff("2026-12-12", "15:00", "Europe/London")).toBe("2026-12-12T15:00:00+00:00");
    expect(kickoff("2026-12-12", "19:00", "UTC")).toBe("2026-12-12T19:00:00+00:00");
    expect(kickoff("2026-12-12", "19:00", "Asia/Kolkata")).toBe("2026-12-12T19:00:00+05:30");
  });
  it("and none when the game has no time or no clock yet", () => {
    expect(kickoff("2026-12-12", null, "Europe/London")).toBeNull();
    expect(kickoff("2026-12-12", "15:00", null)).toBeNull();
  });
  it("read back as the local date and time", () => {
    expect(local("2026-03-08T07:30:00Z", "America/New_York")).toEqual({ date: "2026-03-08", time: "03:30" });
    expect(local("2026-12-02T04:30:00Z", "America/Los_Angeles")).toEqual({ date: "2026-12-01", time: "20:30" });
    expect(local("2026-12-01T23:30:00-05:00", null)).toEqual({ date: "2026-12-02", time: "04:30" });
  });
});

describe("days on the calendar", () => {
  it("add across a month and a year", () => {
    expect(addDays("2026-02-28", 1)).toBe("2026-03-01");
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("count the days between two dates, either way round", () => {
    expect(daysApart("2026-12-31", "2027-01-02")).toBe(2);
    expect(daysApart("2027-01-02", "2026-12-31")).toBe(2);
    expect(daysApart("2026-03-07", "2026-03-10")).toBe(3);
  });
  it("give a moment's day in UTC", () => {
    expect(utcDay("2026-12-01T23:30:00-05:00")).toBe("2026-12-02");
    expect(utcDay(Date.parse("2026-12-01T00:00:00Z"))).toBe("2026-12-01");
    expect(utcDay(new Date("2026-12-01T12:00:00Z"))).toBe("2026-12-01");
  });
});
