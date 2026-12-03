import assert from "node:assert/strict";
import { test } from "node:test";

import {
  helpSearchHref,
  releaseDay,
  whatsNewAction,
  whatsNewCount,
  whatsNewPictogram,
} from "../help-shell.function.ts";
import type { WhatsNewEntry } from "../whats-new-notes.function.ts";

const entry = (key: string, href: string | null = null): WhatsNewEntry => ({
  key,
  title: "A title",
  body: "A body",
  href,
});

test("Search help: the served search address with the query, never a blank or non-https one", () => {
  assert.equal(
    helpSearchHref("https://docs.example.test/en/search", "  add a coach "),
    "https://docs.example.test/en/search?q=add+a+coach",
  );
  assert.equal(
    helpSearchHref("https://docs.example.test/en/search?lang=en", "pay"),
    "https://docs.example.test/en/search?lang=en&q=pay",
  );
  assert.equal(helpSearchHref("", "pay"), null, "no Help Centre set");
  assert.equal(helpSearchHref("https://docs.example.test/en/search", "   "), null);
  assert.equal(helpSearchHref("http://docs.example.test/en/search", "pay"), null);
  assert.equal(helpSearchHref("not a url", "pay"), null);
});

test("What's new count: the due release's console highlights, none once seen", () => {
  assert.equal(whatsNewCount(null), 0);
  assert.equal(whatsNewCount({ items: { console: [1, 2, 3] } }), 3);
  assert.equal(whatsNewCount({ items: { console: [] } }), 0);
});

test("an item's action: a note's https link is Show me; a built-in highlight opens its page", () => {
  assert.deepEqual(whatsNewAction(entry("studio:n1", "https://academorix.example/notes/n1")), {
    kind: "show",
    href: "https://academorix.example/notes/n1",
    external: true,
  });
  assert.deepEqual(whatsNewAction(entry("whatsNew.console.people.title|Everyone in one place")), {
    kind: "show",
    to: "/people",
    external: false,
  });
  assert.deepEqual(whatsNewAction(entry("whatsNew.console.tables.title|Tables your way")), {
    kind: "try",
    to: "/athletes",
    external: false,
  });
  assert.deepEqual(whatsNewAction(entry("whatsNew.console.commandCenter.title|A command centre")), {
    kind: "try",
    to: "/",
    external: false,
  });
});

test("no action for an unknown highlight, a note with no link or a non-https link", () => {
  assert.equal(whatsNewAction(entry("whatsNew.console.unknown.title|Something")), null);
  assert.equal(whatsNewAction(entry("whatsNew.console.toString.title|Something")), null);
  assert.equal(whatsNewAction(entry("studio:n2")), null);
  assert.equal(whatsNewAction(entry("studio:n3", "http://academorix.example/n3")), null);
});

test("every item has a pictogram tile: its own, else the brand's next mark", () => {
  assert.equal(whatsNewPictogram(entry("whatsNew.console.people.title|x")), "athlete");
  assert.equal(whatsNewPictogram(entry("whatsNew.console.commandCenter.title|x")), "report");
  assert.equal(whatsNewPictogram(entry("whatsNew.console.tables.title|x")), "ui-filter");
  assert.equal(whatsNewPictogram(entry("studio:n1", "https://academorix.example/n1")), "next");
});

test("the release day is the UTC day in the viewer's language, the raw day when unreadable", () => {
  assert.equal(releaseDay("2026-10-19", "en-GB"), "19 Oct 2026");
  assert.match(releaseDay("2026-10-19", "ar"), /2026|٢٠٢٦/);
  assert.equal(releaseDay("not a day", "en-GB"), "not a day");
});
