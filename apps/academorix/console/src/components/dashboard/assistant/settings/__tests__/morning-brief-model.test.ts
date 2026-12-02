import assert from "node:assert/strict";
import test from "node:test";

import type { MorningBriefChannel, MorningBriefSettings } from "@academorix/api";

import {
  BRIEF_TIMES,
  DEFAULT_BRIEF_TIME,
  briefChannelRows,
  briefLocaleOf,
  briefScheduleOf,
  deviceTimeZone,
} from "../morning-brief-model.ts";

const EMAIL: MorningBriefChannel[] = ["email"];

const off: MorningBriefSettings = {
  available: true,
  optedIn: false,
  time: null,
  timeZone: null,
  channels: [],
  locale: null,
  channelOptions: [
    { channel: "email", available: true, reason: null },
    { channel: "whatsapp", available: false, reason: "not_linked" },
    { channel: "telegram", available: false, reason: "flag_off" },
  ],
};

test("times are quarter hours from 05:00 to 21:45", () => {
  assert.equal(BRIEF_TIMES[0], "05:00");
  assert.equal(BRIEF_TIMES.at(-1), "21:45");
  assert.equal(BRIEF_TIMES.length, 68);
  assert.ok(BRIEF_TIMES.includes(DEFAULT_BRIEF_TIME));
  assert.ok(!BRIEF_TIMES.includes("07:10"));
});

test("the brief's language follows the app's (en, ar, ru)", () => {
  assert.equal(briefLocaleOf("ar"), "ar");
  assert.equal(briefLocaleOf("ru"), "ru");
  assert.equal(briefLocaleOf("fr"), "en");
  assert.equal(briefLocaleOf("zh-Hans"), "en");
  assert.ok(deviceTimeZone().length > 0);
});

test("channel rows carry the server's reason and stay disabled until offered", () => {
  assert.deepEqual(briefChannelRows(off), [
    { channel: "email", selected: false, disabled: false, reason: null },
    { channel: "whatsapp", selected: false, disabled: true, reason: "not_linked" },
    { channel: "telegram", selected: false, disabled: true, reason: "flag_off" },
  ]);
  // A channel chosen earlier and no longer offered stays shown, so it can be cleared.
  const kept = briefChannelRows({ ...off, channels: ["telegram"] });
  assert.deepEqual(kept[2], {
    channel: "telegram",
    selected: true,
    disabled: false,
    reason: "flag_off",
  });
});

test("switching on saves the default time, the device zone and the app language", () => {
  assert.deepEqual(briefScheduleOf(off, {}, { timeZone: "Asia/Dubai", appLocale: "ar" }), {
    optedIn: true,
    time: DEFAULT_BRIEF_TIME,
    timeZone: "Asia/Dubai",
    channels: [],
    locale: "ar",
  });
});

test("a change keeps the rest, and never sends a channel the server refuses", () => {
  const on = { ...off, optedIn: true, time: "06:30", channels: EMAIL };
  const r = briefScheduleOf(
    on,
    { channels: ["whatsapp", "email", "telegram"] },
    { timeZone: "Europe/London", appLocale: "en" },
  );
  assert.deepEqual(r.channels, ["email"]);
  assert.equal(r.time, "06:30");
  assert.equal(
    briefScheduleOf(on, { time: "07:10" }, { timeZone: "UTC", appLocale: "en" }).time,
    "06:30",
  );
  assert.equal(
    briefScheduleOf(on, { time: "08:15" }, { timeZone: "UTC", appLocale: "en" }).time,
    "08:15",
  );
});
