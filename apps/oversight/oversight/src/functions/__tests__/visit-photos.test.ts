import assert from "node:assert/strict";
import { test } from "node:test";

import { photoNames, photoWrite } from "../visit-photos.function.ts";

const LIST = [
  { name: "gate.jpg", fileId: "fil_1", state: "clean" },
  { name: "fence.jpg", state: "clean" },
  { name: "net.jpg", fileId: "fil_2", state: "clean" },
] as const;

test("a photo goes back by its file id, or by its name when it has no file, in any order", () => {
  assert.deepEqual(photoWrite(LIST), { photos: ["fence.jpg"], photoFileIds: ["fil_1", "fil_2"] });
  assert.deepEqual(photoWrite([...LIST].reverse()), {
    photos: ["fence.jpg"],
    photoFileIds: ["fil_2", "fil_1"],
  });
});

test("a new file is added once, after the ones the item holds", () => {
  assert.deepEqual(photoWrite(LIST, ["fil_3", "fil_1"]).photoFileIds, ["fil_1", "fil_2", "fil_3"]);
  assert.deepEqual(photoWrite([], ["fil_9"]), { photos: [], photoFileIds: ["fil_9"] });
});

test("a file the server found unsafe is neither sent back nor listed", () => {
  const list = [...LIST, { name: "bad.jpg", fileId: "fil_x", state: "rejected" }] as const;
  assert.deepEqual(photoWrite(list).photoFileIds, ["fil_1", "fil_2"]);
  assert.deepEqual(photoNames(list), ["gate.jpg", "fence.jpg", "net.jpg"]);
});
