#!/usr/bin/env node
/*
 * No realistic child photo on any landing page (ACA-3126). The library's photos are split into
 * children and no-children in `src/functions/marketing/photo-children.function.ts`; this guard fails
 * when a photo (a `PHOTOS` entry or a file in `public/photos`) is not classified, when a photo whose
 * people include an athlete is called child-free, and when any landing route, component, content file,
 * constant, style or live shot names a child photo id, in any form (`img-008`, `/photos/img-008.webp`).
 * The only athlete face a page may draw is the 3D cast (`public/cast/char-*`, child-imagery.test.mjs).
 * Pure: reads files.
 *
 *   node scripts/run-node-tests.mjs scripts/__tests__/child-photo-ids.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  CHILD_PHOTO_IDS,
  NO_CHILD_PHOTO_IDS,
  isChildPhoto,
} from "../../src/functions/marketing/photo-children.function.ts";
import { PHOTOS } from "../../src/functions/marketing/photos.function.ts";

const WEB = fileURLToPath(new URL("../../", import.meta.url));
const read = (p) => readFileSync(join(WEB, p), "utf8");

/** The library itself and its classification: the only files allowed to name a child photo. */
const LIBRARY = new Set([
  "src/functions/marketing/photos.function.ts",
  "src/functions/marketing/photo-children.function.ts",
]);

/** Text files a page is built from. */
const TEXT = /\.(?:tsx?|mjs|js|json|mdx?|css)$/;

/** Every text file under a folder of the landing, relative to apps/academorix/landing. */
function files(dir) {
  return readdirSync(join(WEB, dir)).flatMap((name) => {
    const p = `${dir}/${name}`;
    if (statSync(join(WEB, p)).isDirectory()) return files(p);
    return TEXT.test(name) ? [p] : [];
  });
}

const children = new Set(CHILD_PHOTO_IDS);
const free = new Set(NO_CHILD_PHOTO_IDS);

describe("no realistic child photo on any landing page (ACA-3126)", () => {
  test("every library photo is classified exactly once", () => {
    const ids = Object.keys(PHOTOS).sort();
    assert.ok(ids.length > 60, `only ${ids.length} photos in the library`);
    const both = ids.filter((id) => children.has(id) && free.has(id));
    assert.deepEqual(both, [], "a photo is either a child photo or not");
    const unclassified = ids.filter((id) => !children.has(id) && !free.has(id));
    assert.deepEqual(
      unclassified,
      [],
      "classify the new photo in src/functions/marketing/photo-children.function.ts before using it",
    );
    const stale = [...children, ...free].filter((id) => !(id in PHOTOS));
    assert.deepEqual(stale, [], "a classified id that is not in the library");
  });

  test("every file in public/photos is a classified library photo", () => {
    const onDisk = readdirSync(join(WEB, "public/photos"))
      .filter((n) => /\.(?:webp|avif|png|jpe?g)$/.test(n))
      .map((n) => n.replace(/\.[a-z]+$/, ""));
    assert.ok(onDisk.length > 60, `only ${onDisk.length} photo files`);
    const unknown = onDisk.filter((id) => !children.has(id) && !free.has(id));
    assert.deepEqual(unknown, []);
  });

  test("a photo of an athlete is never called child-free", () => {
    const athletes = Object.entries(PHOTOS)
      .filter(([, m]) => m.roles.includes("athlete"))
      .map(([id]) => id);
    assert.ok(athletes.length > 20);
    assert.deepEqual(
      athletes.filter((id) => !children.has(id)),
      [],
    );
  });

  test("isChildPhoto follows the list", () => {
    assert.equal(isChildPhoto("img-008"), true);
    assert.equal(isChildPhoto("img-175"), false);
    assert.equal(isChildPhoto("char-zayd"), false);
  });

  test("no landing source names a child photo", () => {
    const sources = [...files("src"), ...files("components")].filter((p) => !LIBRARY.has(p));
    assert.ok(sources.length > 500, `only ${sources.length} landing sources found`);
    const found = sources.flatMap((p) =>
      [...read(p).matchAll(/\bimg-\d{3}\b/g)]
        .filter((m) => children.has(m[0]))
        .map((m) => `${p}: ${m[0]}`),
    );
    assert.deepEqual(found, []);
  });

  test("no page picks library photos by role or sport (a pick could land on a child)", () => {
    const sources = files("src").filter((p) => !LIBRARY.has(p));
    const found = sources.filter((p) => /\bPHOTOS_BY_(?:ROLE|SPORT)\b/.test(read(p)));
    assert.deepEqual(found, []);
  });

  test("the photo kit refuses a child photo, wherever its id comes from (CMS included)", () => {
    const s = read("src/components/land/kit/photo.tsx");
    assert.match(s, /!isChildPhoto\(id\)/);
  });
});
