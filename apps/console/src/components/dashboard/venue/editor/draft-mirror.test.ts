import assert from "node:assert/strict";
import { test } from "node:test";

import type { VenueModel } from "@academorix/venue";

import {
  mirrorClear,
  mirrorKeyOf,
  mirrorRead,
  mirrorWrite,
  offersMirror,
  type MirrorStore,
  type ParseModel,
} from "./draft-mirror.ts";

const model = (name: string) => ({ name, spaces: [] }) as unknown as VenueModel;
const accept: ParseModel = (input) => ({ ok: true, model: input as VenueModel });
const refuse: ParseModel = () => ({ ok: false, problems: ["no"] });

function fakeStore(): MirrorStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}
const brokenStore: MirrorStore = {
  getItem() {
    throw new Error("blocked");
  },
  setItem() {
    throw new Error("quota");
  },
  removeItem() {
    throw new Error("blocked");
  },
};

test("the key carries the academy and the venue, and there is none without an academy", () => {
  assert.equal(mirrorKeyOf("ten_1", "res_9"), "academorix.venue-draft.ten_1.res_9");
  assert.equal(mirrorKeyOf(null, "res_9"), null);
  assert.equal(mirrorKeyOf(undefined, "res_9"), null);
});

test("what is written reads back with its base version", () => {
  const s = fakeStore();
  mirrorWrite("k", model("Mine"), 7, s, 1234);
  const m = mirrorRead("k", accept, s);
  assert.equal(m?.base, 7);
  assert.equal(m?.at, 1234);
  assert.equal(m ? (m.model as unknown as { name: string }).name : null, "Mine");
});

test("clearing removes it", () => {
  const s = fakeStore();
  mirrorWrite("k", model("Mine"), 1, s);
  mirrorClear("k", s);
  assert.equal(mirrorRead("k", accept, s), null);
  assert.equal(s.data.size, 0);
});

test("a missing key or store does nothing and reads nothing", () => {
  const s = fakeStore();
  mirrorWrite(null, model("x"), 1, s);
  mirrorWrite("k", model("x"), 1, null);
  assert.equal(s.data.size, 0);
  assert.equal(mirrorRead(null, accept, s), null);
  assert.equal(mirrorRead("k", accept, null), null);
});

test("a blocked or full store never throws: the edits stay in memory", () => {
  assert.doesNotThrow(() => mirrorWrite("k", model("x"), 1, brokenStore));
  assert.doesNotThrow(() => mirrorClear("k", brokenStore));
  assert.equal(mirrorRead("k", accept, brokenStore), null);
});

test("damaged, foreign or invalid records read as nothing", () => {
  const s = fakeStore();
  s.data.set("k", "{not json");
  assert.equal(mirrorRead("k", accept, s), null);
  s.data.set("k", JSON.stringify({ model: model("x") }));
  assert.equal(mirrorRead("k", accept, s), null, "no base version");
  s.data.set("k", JSON.stringify({ base: "3", model: model("x") }));
  assert.equal(mirrorRead("k", accept, s), null, "base is not a number");
  s.data.set("k", JSON.stringify({ base: 3, model: model("x") }));
  assert.equal(mirrorRead("k", refuse, s), null, "the model fails the venue schema");
});

const mirrorOf = (name: string, base: number) => ({ base, model: model(name), at: 0 });

test("a mirrored draft that differs and sits on the server's version is offered", () => {
  assert.equal(offersMirror(mirrorOf("Mine", 5), model("Theirs"), 5), true);
  assert.equal(offersMirror(mirrorOf("Mine", 6), model("Theirs"), 5), true);
  assert.equal(offersMirror(mirrorOf("Mine", 5), null, 5), true, "the server has no model yet");
});

test("a mirror equal to the server's draft, on an older version, or absent is not offered", () => {
  assert.equal(offersMirror(mirrorOf("Same", 5), model("Same"), 5), false);
  assert.equal(offersMirror(mirrorOf("Mine", 4), model("Theirs"), 5), false);
  assert.equal(offersMirror(null, model("Theirs"), 5), false);
});
