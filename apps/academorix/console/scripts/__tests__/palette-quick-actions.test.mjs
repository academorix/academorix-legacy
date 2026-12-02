#!/usr/bin/env node
/*
 * K1 (ACA-703): typed words start a form with them filled in. Which rows a text offers, how a name
 * is split, that a hand-off lives in memory for one minute and is never consumed by a peek, and
 * that the ⌘K announcement title is not labelled as an AI draft.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  prefillFromDraft,
  prefillFromTyped,
} from "../../src/components/dashboard/notifications/announcement-handoff.ts";
import {
  FORM_HANDOFF_KEEP_MS,
  HANDOFF_NAME_MAX,
  clearAthleteNameHandOff,
  clearTeamNameHandOff,
  handOffAthleteName,
  handOffTeamName,
  peekAthleteNameHandOff,
  peekTeamNameHandOff,
  splitName,
} from "../../src/components/platform/command-center/form-handoff.ts";
import {
  QUICK_ACTION_HREF,
  QUICK_ACTION_MAX,
  quickActionsFor,
} from "../../src/components/platform/command-center/quick-actions.ts";

const kinds = (input, extra = {}) =>
  quickActionsFor({ input, kind: null, displayId: false, ...extra }).map((q) => q.kind);

test("a short name offers athlete, team and announcement; a sentence only the announcement", () => {
  assert.deepEqual(kinds("Sara Ali"), ["athlete", "team", "announce"]);
  assert.deepEqual(kinds("  U  Falcons "), ["athlete", "team", "announce"]);
  assert.deepEqual(kinds("Training moves to the indoor hall on Friday"), ["announce"]);
  assert.deepEqual(kinds("U12 Falcons"), ["announce"], "digits are not a person's name");
  assert.deepEqual(quickActionsFor({ input: "  Sara   Ali ", kind: null, displayId: false })[0], {
    kind: "athlete",
    text: "Sara Ali",
  });
});

test("no form for a kind search, a display id, one letter or a very long text", () => {
  assert.deepEqual(kinds("Sara", { kind: "athlete" }), []);
  assert.deepEqual(kinds("ATH-000123", { displayId: true }), []);
  assert.deepEqual(kinds("@athlete sara"), []);
  assert.deepEqual(kinds("S"), []);
  assert.deepEqual(kinds(""), []);
  assert.deepEqual(kinds("x".repeat(QUICK_ACTION_MAX + 1)), []);
  assert.deepEqual(kinds("x".repeat(QUICK_ACTION_MAX)), ["athlete", "team", "announce"]);
});

test("each row opens its create form, the same address the nav's create entry uses", () => {
  const nav = readFileSync(
    new URL("../../src/components/dashboard/nav.ts", import.meta.url),
    "utf8",
  );
  assert.ok(nav.includes("${D}/people/athletes/new"));
  assert.ok(nav.includes("${D}/teams/new"));
  assert.deepEqual(QUICK_ACTION_HREF, {
    athlete: "/people/athletes/new",
    team: "/teams/new",
    announce: "/communication/announcements/new",
  });
});

test("a name splits into first and the rest, folded and capped", () => {
  assert.deepEqual(splitName("Sara"), { firstName: "Sara", lastName: "" });
  assert.deepEqual(splitName(" Sara  Al   Ali "), { firstName: "Sara", lastName: "Al Ali" });
  const long = splitName("A".repeat(HANDOFF_NAME_MAX + 20));
  assert.equal(long.firstName.length, HANDOFF_NAME_MAX);
});

test("a hand-off waits one minute, a peek never consumes it, clear forgets it", () => {
  const t0 = 1_000_000;
  handOffAthleteName("Sara Ali", t0);
  assert.deepEqual(peekAthleteNameHandOff(t0 + 10), { firstName: "Sara", lastName: "Ali" });
  assert.deepEqual(peekAthleteNameHandOff(t0 + 20), { firstName: "Sara", lastName: "Ali" });
  assert.equal(peekAthleteNameHandOff(t0 + FORM_HANDOFF_KEEP_MS + 1), null);
  clearAthleteNameHandOff();
  assert.equal(peekAthleteNameHandOff(t0 + 10), null);

  handOffTeamName("  Falcons  ", t0);
  assert.deepEqual(peekTeamNameHandOff(t0), { name: "Falcons" });
  clearTeamNameHandOff();
  assert.equal(peekTeamNameHandOff(t0), null);
  handOffTeamName("   ", t0);
  assert.equal(peekTeamNameHandOff(t0), null, "blank words hand nothing over");
});

test("the announcement title from ⌘K is the person's words, not an AI draft", () => {
  assert.deepEqual(prefillFromTyped("  Pitch  closed today "), {
    title: "Pitch closed today",
    body: "",
    personas: ["guardian"],
    push: true,
    email: true,
    fromAssistant: false,
  });
  assert.equal(prefillFromTyped("x".repeat(200)).title.length, 120);
  const ai = prefillFromDraft({ title: "T", body: "B", audience: ["coach"], channels: ["push"] });
  assert.equal(ai.fromAssistant, true);
  const composer = readFileSync(
    new URL("../../src/components/dashboard/notifications/send-announcement.tsx", import.meta.url),
    "utf8",
  );
  assert.match(composer, /prefill\?\.fromAssistant &&/);
});

test("the rows are behind palette.actions and checked against what the person may open", () => {
  const src = readFileSync(
    new URL("../../src/components/platform/command-center/command-center.tsx", import.meta.url),
    "utf8",
  );
  assert.match(src, /useFlag\("palette\.actions"\)/);
  assert.match(src, /\.filter\(\(q\) => canOpen\(QUICK_ACTION_HREF\[q\.kind\]\)\)/);
});
