import assert from "node:assert/strict";
import { test } from "node:test";

import type { VenueModel } from "@academorix/venue-geometry";

import {
  mirrorClear,
  mirrorKeyOf,
  mirrorOwnerOf,
  mirrorPersonOf,
  mirrorPurge,
  mirrorPurgeOthers,
  mirrorRead,
  mirrorWrite,
  offersMirror,
  planConflictChoice,
  type MirrorStore,
  type ParseModel,
} from "../draft-mirror.ts";

const model = (name: string) => ({ name, spaces: [] }) as unknown as VenueModel;
const accept: ParseModel = (input) => ({ ok: true, model: input as VenueModel });
const refuse: ParseModel = () => ({ ok: false, problems: ["no"] });

function fakeStore(): MirrorStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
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

test("the key carries the academy, the person and the venue, and there is none without both", () => {
  assert.equal(mirrorKeyOf("ten_1", "usr_2", "res_9"), "academorix.venue-draft.ten_1.usr_2.res_9");
  assert.equal(mirrorKeyOf(null, "usr_2", "res_9"), null);
  assert.equal(mirrorKeyOf("ten_1", undefined, "res_9"), null);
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

test("purging keeps this person's drafts and removes everybody else's, and old keys with no person", () => {
  const s = fakeStore();
  const mine = mirrorOwnerOf("ten_1", "usr_2");
  s.data.set("academorix.venue-draft.ten_1.usr_2.res_1", "mine");
  s.data.set("academorix.venue-draft.ten_1.usr_9.res_1", "theirs");
  s.data.set("academorix.venue-draft.ten_1.res_1", "an older key");
  s.data.set("academorix.other.thing", "not ours");
  assert.equal(mirrorPurge(mine, s), 2);
  assert.deepEqual([...s.data.keys()].sort(), [
    "academorix.other.thing",
    "academorix.venue-draft.ten_1.usr_2.res_1",
  ]);
});

test("purging with no owner removes every mirrored draft and nothing else", () => {
  const s = fakeStore();
  s.data.set("academorix.venue-draft.ten_1.usr_2.res_1", "a");
  s.data.set("academorix.venue-draft.ten_2.usr_3.res_4", "b");
  s.data.set("academorix.venue.view", "kept");
  assert.equal(mirrorPurge(null, s), 2);
  assert.deepEqual([...s.data.keys()], ["academorix.venue.view"]);
});

test("a store that cannot list its keys, or throws, purges nothing and never throws", () => {
  assert.equal(mirrorPurge(null, null), 0);
  assert.equal(mirrorPurge(null, brokenStore), 0);
});

test("a mirror key names its person, an older key names none", () => {
  assert.equal(mirrorPersonOf("academorix.venue-draft.ten_1.usr_2.res_1"), "usr_2");
  assert.equal(mirrorPersonOf("academorix.venue-draft.ten_1.res_1"), null);
  assert.equal(mirrorPersonOf("academorix.other.ten_1.usr_2.res_1"), null);
});

test("purging others keeps the same person in every academy and removes other people and keys with no person", () => {
  const s = fakeStore();
  s.data.set("academorix.venue-draft.ten_1.usr_2.res_1", "mine");
  s.data.set("academorix.venue-draft.ten_2.usr_2.res_4", "mine, other academy");
  s.data.set("academorix.venue-draft.ten_1.usr_9.res_1", "theirs");
  s.data.set("academorix.venue-draft.ten_2.usr_9.res_4", "theirs, other academy");
  s.data.set("academorix.venue-draft.ten_1.res_1", "an older key");
  s.data.set("academorix.other.thing", "not ours");
  assert.equal(mirrorPurgeOthers("usr_2", s), 3);
  assert.deepEqual([...s.data.keys()].sort(), [
    "academorix.other.thing",
    "academorix.venue-draft.ten_1.usr_2.res_1",
    "academorix.venue-draft.ten_2.usr_2.res_4",
  ]);
});

test("purging others with no person removes every mirrored draft, and a broken store never throws", () => {
  const s = fakeStore();
  s.data.set("academorix.venue-draft.ten_1.usr_2.res_1", "a");
  assert.equal(mirrorPurgeOthers(null, s), 1);
  assert.equal(mirrorPurgeOthers("usr_2", null), 0);
  assert.equal(mirrorPurgeOthers("usr_2", brokenStore), 0);
});

test("planConflictChoice: keep-mine rebases on the version the conflict named, saves, and reads nothing from the server", () => {
  assert.deepEqual(planConflictChoice("keep-mine", { serverDraftVersion: 7 }), {
    choice: "keep-mine",
    version: 7,
    saved: null,
    save: true,
  });
  // even if a server answer is at hand it is ignored: the person's edits win
  assert.equal(
    (
      planConflictChoice(
        "keep-mine",
        { serverDraftVersion: 7 },
        {
          model: model("server"),
          draftVersion: 9,
        },
      ) as { version: number }
    ).version,
    7,
  );
});

test("planConflictChoice: use-server takes the server's draft and version, starts a fresh history and clears the mirror and the failed save", () => {
  const server = model("server");
  assert.deepEqual(
    planConflictChoice("use-server", { serverDraftVersion: 7 }, { model: server, draftVersion: 9 }),
    {
      choice: "use-server",
      version: 9,
      saved: server,
      working: server,
      clearMirror: true,
      clearFailed: true,
    },
  );
  // a venue with no draft on the server: nothing to draw on, the saved model is empty too
  assert.deepEqual(
    planConflictChoice("use-server", { serverDraftVersion: 7 }, { model: null, draftVersion: 9 }),
    {
      choice: "use-server",
      version: 9,
      saved: null,
      working: null,
      clearMirror: true,
      clearFailed: true,
    },
  );
});

test("planConflictChoice: use-server without a server answer changes nothing and asks for an error", () => {
  for (const none of [undefined, null])
    assert.deepEqual(planConflictChoice("use-server", { serverDraftVersion: 7 }, none), {
      choice: "use-server",
      error: true,
    });
});
