import assert from "node:assert/strict";
import { test } from "node:test";

import { createAssistantContextRegistry } from "@academorix/api";

import { lookingAtView, nameableRoute, pathOf, pillWords } from "../assistant-pill-model.ts";

test("pathOf keeps the path alone", () => {
  assert.equal(pathOf("/people/athletes?view=board#top"), "/people/athletes");
  assert.equal(pathOf(""), "/");
  assert.equal(pathOf("/"), "/");
});

test("nameableRoute names the page the person is on", () => {
  assert.equal(nameableRoute("/people/athletes", "/people/athletes"), "/people/athletes");
  assert.equal(
    nameableRoute("/people/athletes", "/people/athletes?view=board"),
    "/people/athletes",
  );
  assert.equal(nameableRoute("/", "/"), "/");
});

test("a page the sanitizer closes is never named (medical, safeguarding, incidents, the access log)", () => {
  const registry = createAssistantContextRegistry();
  for (const path of [
    "/health/medical",
    "/health/safeguarding/case_1",
    "/health/incidents",
    "/health/access-log",
    "/settings/safeguarding",
  ]) {
    registry.setRoute(path);
    assert.equal(nameableRoute(registry.current().route, path), null, path);
  }
  registry.setRoute("/people/athletes");
  assert.equal(nameableRoute(registry.current().route, "/people/athletes"), "/people/athletes");
});

test("pillWords says the page, or asks the Assistant with no page", () => {
  assert.deepEqual(pillWords("Athletes"), {
    key: "console.assistant.pill.askAbout",
    vars: { page: "Athletes" },
  });
  assert.deepEqual(pillWords("  Money  "), {
    key: "console.assistant.pill.askAbout",
    vars: { page: "Money" },
  });
  assert.deepEqual(pillWords(null), { key: "console.assistant.pill.ask" });
  assert.deepEqual(pillWords("   "), { key: "console.assistant.pill.ask" });
});

test("lookingAtView: the record first, then the page, then nothing", () => {
  assert.deepEqual(lookingAtView({ kind: "athlete", label: "Athlete · Omar" }, "Athletes"), {
    source: "record",
    kind: "athlete",
    label: "Athlete · Omar",
  });
  assert.deepEqual(lookingAtView({ kind: null, label: null }, "Athletes"), {
    source: "page",
    kind: "page",
    label: "Athletes",
  });
  assert.deepEqual(lookingAtView({ kind: null, label: " " }, " Teams "), {
    source: "page",
    kind: "page",
    label: "Teams",
  });
  assert.equal(lookingAtView({ kind: null, label: null }, null), null);
});

test("on a closed page the chip and the opener name nothing", () => {
  const registry = createAssistantContextRegistry();
  registry.setRoute("/health/medical");
  const undo = registry.set({ kind: "athlete", recordId: "ath_1", label: "Omar" });
  const ctx = registry.current();
  const page = nameableRoute(ctx.route, "/health/medical");
  assert.equal(page, null);
  assert.equal(lookingAtView({ kind: ctx.kind, label: ctx.label }, page), null);
  assert.deepEqual(pillWords(page), { key: "console.assistant.pill.ask" });
  undo();
});
