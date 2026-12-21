import assert from "node:assert/strict";
import test from "node:test";
import {
  localDateTime, parseFutureLocalDateTime, snoozeDeadline, snoozeState, tomorrowAtNine,
} from "../client/snooze.ts";

test("a serialized host timestamp remains snoozed or returns due at the boundary", () => {
  const stored = JSON.parse(JSON.stringify({ until: 1700000000000 })).until;
  assert.equal(snoozeState(stored, stored - 1), "snoozed");
  assert.equal(snoozeState(stored, stored), "due");
  assert.equal(snoozeState(stored, stored + 90000), "due");
  assert.equal(snoozeState(null, stored), null);
});

test("invalid and absent metadata cannot create a reminder", () => {
  for (const value of [null, undefined, "", "1700000000000", 0, -1, NaN, Infinity, 1.5, 9e15]) {
    assert.equal(snoozeDeadline(value), null);
  }
});

test("custom entry uses local time and rejects invalid, current or past times", () => {
  const now = new Date(2026, 11, 20, 20, 0).getTime();
  const nextMinute = new Date(2026, 11, 20, 20, 1);
  assert.equal(localDateTime(nextMinute), "2026-12-20 20:01");
  assert.equal(parseFutureLocalDateTime(" 2026-12-20 20:01 ", now), nextMinute.getTime());
  for (const value of ["2026-12-20 19:59", "2026-12-20 20:00", "2026-12-21 24:00", "2027-02-29 09:00", "2026-12-21T09:00"]) {
    assert.equal(parseFutureLocalDateTime(value, now), null);
  }
  assert.equal(parseFutureLocalDateTime("2028-02-29 09:00", now), new Date(2028, 1, 29, 9).getTime());
});

test("tomorrow 09:00 is a calendar time, including year boundaries", () => {
  assert.equal(tomorrowAtNine(new Date(2026, 11, 31, 23, 55).getTime()), new Date(2027, 0, 1, 9).getTime());
});

test("a daylight-saving gap is not silently shifted in New York", () => {
  const original = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    const now = new Date(2027, 2, 13, 10).getTime();
    assert.equal(parseFutureLocalDateTime("2027-03-14 02:30", now), null);
    assert.equal(tomorrowAtNine(now), new Date(2027, 2, 14, 9).getTime());
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});
