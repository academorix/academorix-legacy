import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PAST_ANNOUNCEMENTS,
  isReleaseDate,
  pastAnnouncements,
  type WhatsNewLike,
} from "../whats-new.ts";

const tour = (over: Partial<WhatsNewLike> & { id: string }): WhatsNewLike => ({
  kind: "whats_new",
  app: "console",
  enabled: true,
  module: null,
  audience: [],
  release: { number: 1, version: "1.0.0", date: "2026-11-09" },
  slides: [{ text: { en: { title: `Title of ${over.id}` } } }],
  ...over,
});

test("only What's new tours with a release are listed", () => {
  const list = pastAnnouncements([
    tour({ id: "whats-new.console" }),
    tour({ id: "console.overview.coach", kind: "story" }),
    tour({ id: "welcome.console", kind: "welcome" }),
    tour({ id: "whats-new.mobile", app: "mobile", release: null }),
  ]);
  assert.deepEqual(
    list.map((a) => a.id),
    ["whats-new.console"],
  );
});

test("newest release date first, then the higher release number, then the id", () => {
  const list = pastAnnouncements([
    tour({ id: "b", release: { number: 2, version: "1.8.0", date: "2026-11-05" } }),
    tour({ id: "a", release: { number: 4, version: "1.8.1", date: "2026-11-09" } }),
    tour({ id: "d", release: { number: 3, version: "1.8.1", date: "2026-11-09" } }),
    tour({ id: "c", release: { number: 3, version: "1.8.1", date: "2026-11-09" } }),
  ]);
  assert.deepEqual(
    list.map((a) => a.id),
    ["a", "c", "d", "b"],
  );
});

test("a release with an unreadable date is left out", () => {
  const list = pastAnnouncements([
    tour({ id: "ok" }),
    tour({ id: "words", release: { number: 1, version: "1.0.0", date: "last week" } }),
    tour({ id: "no-day", release: { number: 1, version: "1.0.0", date: "2026-02-30" } }),
    tour({ id: "time", release: { number: 1, version: "1.0.0", date: "2026-11-09T10:00:00Z" } }),
  ]);
  assert.deepEqual(
    list.map((a) => a.id),
    ["ok"],
  );
});

test("the list stops at the limit and never goes below zero", () => {
  const many = Array.from({ length: PAST_ANNOUNCEMENTS + 3 }, (_, i) =>
    tour({
      id: `t${i}`,
      release: {
        number: i,
        version: `1.${i}.0`,
        date: `2026-11-${String(i + 1).padStart(2, "0")}`,
      },
    }),
  );
  assert.equal(pastAnnouncements(many).length, PAST_ANNOUNCEMENTS);
  assert.equal(pastAnnouncements(many, 2).length, 2);
  assert.equal(pastAnnouncements(many, -1).length, 0);
});

test("each line carries the title, release, app, switch, module and roles", () => {
  const [line] = pastAnnouncements([
    tour({
      id: "whats-new.video",
      app: "mobile",
      enabled: false,
      module: "video",
      audience: ["owner", "coach"],
      release: { number: 7, version: "1.9.0", date: "2026-10-30" },
      slides: [{ text: { en: { title: "  Video analysis allowances " } } }],
    }),
  ]);
  assert.deepEqual(line, {
    id: "whats-new.video",
    title: "Video analysis allowances",
    app: "mobile",
    version: "1.9.0",
    date: "2026-10-30",
    enabled: false,
    module: "video",
    roles: ["owner", "coach"],
  });
});

test("an untitled tour is named by its id; a blank module means every academy", () => {
  const [line] = pastAnnouncements([
    tour({ id: "whats-new.console", module: "  ", slides: [{ text: { en: { title: "" } } }] }),
  ]);
  assert.equal(line?.title, "whats-new.console");
  assert.equal(line?.module, null);
  assert.deepEqual(line?.roles, []);
});

test("release dates are real calendar days written YYYY-MM-DD", () => {
  assert.equal(isReleaseDate("2026-11-09"), true);
  assert.equal(isReleaseDate("2024-02-29"), true);
  assert.equal(isReleaseDate("2026-02-29"), false);
  assert.equal(isReleaseDate("2026-13-01"), false);
  assert.equal(isReleaseDate("9 Nov 2026"), false);
  assert.equal(isReleaseDate(""), false);
});
