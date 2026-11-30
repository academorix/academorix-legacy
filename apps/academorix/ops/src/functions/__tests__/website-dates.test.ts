import assert from "node:assert/strict";
import { test } from "node:test";

import { moment, shortDay } from "../website-dates.function.ts";

const format = {
  date: (v: string | number | Date, o?: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", o).format(new Date(v)),
  time: (v: string | number | Date, o?: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-GB", { timeStyle: "short", ...o }).format(new Date(v)),
};

test("a day reads day and short month in Dubai time", () => {
  assert.equal(shortDay(format, "2026-11-10T22:30:00Z"), "11 Nov");
  assert.equal(shortDay(format, "2026-11-10T10:00:00Z"), "10 Nov");
});

test("a moment today reads Today and the time; another day reads the date and the time", () => {
  const now = new Date("2026-11-15T09:00:00Z");
  assert.equal(
    moment(format, "2026-11-15T05:20:00Z", (t) => `Today ${t}`, now),
    "Today 09:20",
  );
  assert.equal(
    moment(format, "2026-10-21T11:12:00Z", (t) => `Today ${t}`, now),
    "21 Oct 15:12",
  );
});

test("a day reads day first even where the language's own date order is month first", () => {
  const us = {
    date: (v: string | number | Date, o?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("en-US", o).format(new Date(v)),
    time: (v: string | number | Date, o?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("en-US", { timeStyle: "short", ...o }).format(new Date(v)),
  };
  assert.equal(shortDay(us, "2026-11-10T10:00:00Z"), "10 Nov");
});
