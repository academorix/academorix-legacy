import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(
  new URL("../../components/list-screen/list-screen.tsx", import.meta.url),
  "utf8",
);

test("the after slot is drawn in every state: after the loading / error / empty / grid choice, not inside it", () => {
  const choice = source.indexOf("{query.isPending ? (");
  const closing = source.indexOf("children\n      )}", choice);
  const after = source.indexOf("{after}");
  assert.ok(choice > 0 && closing > choice, "the state choice is there");
  assert.ok(after > closing, "{after} follows the whole choice");
  assert.equal(source.split("{after}").length - 1, 1, "and is drawn once");
});

test("the notice slot is drawn in every state, before the choice", () => {
  const notice = source.indexOf("{notice}");
  assert.ok(notice > 0 && notice < source.indexOf("{query.isPending ? ("));
});

test("a pending or failed query shows Loading or LoadError before the empty state", () => {
  const pending = source.indexOf("query.isPending");
  const failed = source.indexOf("query.isError", pending);
  const empty = source.indexOf("isEmpty ?", failed);
  assert.ok(pending > 0 && failed > pending && empty > failed);
});
