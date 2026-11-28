import assert from "node:assert/strict";
import { test } from "node:test";

import { base64Bytes, pictureMark, pictureReadiness, sendSize } from "./picture-draft.ts";
import type { Underlay } from "./types.ts";

/* "Draw it from the picture" (E6, ACA-1275): what the editor sends with the tracing picture. */

const image = (over: Partial<Underlay> = {}): Underlay => ({
  kind: "image",
  name: "site.png",
  src: "blob:local/1",
  pixels: [4000, 3000],
  segments: null,
  units: null,
  at: [0, 0],
  scale: 0.05,
  opacity: 0.5,
  visible: true,
  calibrated: true,
  ...over,
});

test("a calibrated picture is ready; a missing one or one without a scale says which step is left", () => {
  assert.equal(pictureReadiness(image()), "ready");
  assert.equal(pictureReadiness(null), "noPicture");
  assert.equal(pictureReadiness(image({ kind: "dxf", src: null })), "noPicture");
  assert.equal(pictureReadiness(image({ pixels: null })), "noPicture");
  assert.equal(pictureReadiness(image({ calibrated: false })), "noScale");
});

test("a large picture is scaled down to 2048 on its longer side; a small one keeps its size", () => {
  assert.deepEqual(sendSize([4000, 3000]), { width: 2048, height: 1536 });
  assert.deepEqual(sendSize([1500, 3000]), { width: 1024, height: 2048 });
  assert.deepEqual(sendSize([800, 600]), { width: 800, height: 600 });
});

test("the marked length is the top edge as sent, and its metres do not change with the scaling", () => {
  // 4000 px at 5 cm a pixel: the picture is 200 m wide, sent 2048 px wide
  const m = pictureMark(image(), { width: 2048, height: 1536 });
  assert.deepEqual(m, { a: { x: 0, y: 0 }, b: { x: 2048, y: 0 }, metres: 200 });
});

test("decoded bytes of a base64 text, padding taken off", () => {
  assert.equal(base64Bytes("QUJD"), 3);
  assert.equal(base64Bytes("QUI="), 2);
  assert.equal(base64Bytes("QQ=="), 1);
});
