#!/usr/bin/env node
/*
 * No realistic child photo on any landing page (ACA-3126). The library's photos are split into
 * children and no-children in `src/functions/marketing/photo-children.function.ts`; this guard fails
 * when a photo (a `PHOTOS` entry or a file in `public/photos`) is not classified, when a photo whose
 * people include an athlete is called child-free, and when any landing route, component, content file,
 * constant, style or live shot names a child photo id, in any form (`img-008`, `/photos/img-008.webp`).
 * The only athlete face a page may draw is the 3D cast (`public/cast/char-*`, child-imagery.test.mjs).
 * It also fails when a landing file reads a library photo by id without the photo kit's runtime
 * check `hasPhoto` (ACA-3136), the only check that also stops a child photo id sent from the CMS.
 * The scan root is `src` (routes in `src/app`, components in `src/components`, content, constants,
 * functions and styles), the folders the landing's pages are built from since the structure move.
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

/** Code files: the ones that can read the photo library. */
const CODE = /\.(?:tsx?|mjs|js)$/;

/**
 * The folder every landing page is built from (the structure move put the old root `components`
 * into `src/components`), and the folders inside it that must be scanned, so a future move that
 * empties one fails loudly instead of scanning nothing.
 */
const ROOT = "src";
const MUST_SCAN = { "src/app/": 50, "src/components/": 300, "src/constants/": 50 };

/** The photo kit: the one place that tests library membership itself (`hasPhoto`). */
const KIT = "src/components/land/kit/photo.tsx";

/** Every text file under a folder of the landing, relative to apps/academorix/landing. */
function files(dir) {
  return readdirSync(join(WEB, dir)).flatMap((name) => {
    const p = `${dir}/${name}`;
    if (statSync(join(WEB, p)).isDirectory()) return files(p);
    return TEXT.test(name) ? [p] : [];
  });
}

/**
 * The ways `source` (the file at `path`) reads a library photo by id without the photo kit's
 * runtime check (ACA-3136). Every `PHOTOS[x]` read needs `hasPhoto(x)` before it; membership is
 * never tested by hand (`x in PHOTOS`) outside the kit; `hasPhoto` comes from the kit; nothing
 * iterates the library, imports its unchecked getter, or builds a `/photos/` path from a value.
 */
function bypasses(path, source) {
  const out = [];
  if (path !== KIT && /\bin\s+PHOTOS\b/.test(source))
    out.push(`${path}: tests "in PHOTOS" itself (use hasPhoto from the photo kit)`);
  if (/\bObject\.(?:keys|values|entries)\(\s*PHOTOS\b/.test(source))
    out.push(`${path}: iterates the photo library (a pick could land on a child)`);
  for (const m of source.matchAll(
    /import\s+(?!type\b)\{([^}]*)\}\s+from\s+["'][^"']*\/photos\.function["']/g,
  )) {
    const values = m[1]
      .split(",")
      .map((n) => n.trim())
      .filter((n) => n && !n.startsWith("type "))
      .map((n) => n.split(/\s+as\s+/)[0]);
    for (const name of values.filter((n) => n !== "PHOTOS"))
      out.push(
        `${path}: imports ${name} from the photo library (only PHOTOS, read through hasPhoto)`,
      );
  }
  if (path !== KIT && /\bhasPhoto\(/.test(source)) {
    const fromKit = /import\s+\{[^}]*\bhasPhoto\b[^}]*\}\s+from\s+["'][^"']*kit\/photo["']/.test(
      source,
    );
    if (!fromKit) out.push(`${path}: calls a hasPhoto that is not the photo kit's`);
  }
  for (const m of source.matchAll(/\bPHOTOS\[\s*([^\]\s]+?)(?:\s+as\s+\w+)?\s*\]/g)) {
    if (!source.slice(0, m.index).includes(`hasPhoto(${m[1]})`))
      out.push(`${path}: reads PHOTOS[${m[1]}] without hasPhoto(${m[1]}) before it`);
  }
  if (/\/photos\/\$\{|["'`]\/photos\/["'`]\s*\+/.test(source))
    out.push(`${path}: builds a /photos/ path from a value (draw it with <Photo> or hasPhoto)`);
  return out;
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
    const sources = files(ROOT).filter((p) => !LIBRARY.has(p));
    assert.ok(sources.length > 500, `only ${sources.length} landing sources found`);
    for (const [dir, min] of Object.entries(MUST_SCAN)) {
      const n = sources.filter((p) => p.startsWith(dir)).length;
      assert.ok(n > min, `only ${n} files scanned under ${dir}`);
    }
    const found = sources.flatMap((p) =>
      [...read(p).matchAll(/\bimg-\d{3}\b/g)]
        .filter((m) => children.has(m[0]))
        .map((m) => `${p}: ${m[0]}`),
    );
    assert.deepEqual(found, []);
  });

  test("no page picks library photos by role or sport (a pick could land on a child)", () => {
    const sources = files(ROOT).filter((p) => !LIBRARY.has(p));
    const found = sources.filter((p) => /\bPHOTOS_BY_(?:ROLE|SPORT)\b/.test(read(p)));
    assert.deepEqual(found, []);
  });

  test("every landing file that reads a library photo by id goes through hasPhoto (ACA-3136)", () => {
    const code = files(ROOT).filter((p) => CODE.test(p) && !LIBRARY.has(p));
    for (const [dir, min] of Object.entries(MUST_SCAN)) {
      const n = code.filter((p) => p.startsWith(dir)).length;
      assert.ok(n > min, `only ${n} code files scanned under ${dir}`);
    }
    assert.ok(code.includes(KIT), `the photo kit ${KIT} moved: point KIT at it`);
    const readers = code.filter((p) => /\bPHOTOS\[/.test(read(p)));
    assert.ok(
      readers.length >= 3,
      `only ${readers.length} files read PHOTOS by id: is the scan blind?`,
    );
    assert.deepEqual(
      code.flatMap((p) => bypasses(p, read(p))),
      [],
    );
  });

  test("the hasPhoto guard catches the bypass shapes it exists for", () => {
    const at = "src/components/land/sections/x.tsx";
    const kit = 'import { hasPhoto } from "../../kit/photo";\n';
    // The ACA-3136 shape: membership tested by hand, the read unchecked.
    assert.equal(
      bypasses(at, "const meta = photo && photo in PHOTOS ? PHOTOS[photo as PhotoId] : null;")
        .length,
      2,
    );
    assert.equal(bypasses(at, "const meta = PHOTOS[id];").length, 1);
    assert.equal(bypasses(at, 'const meta = PHOTOS["img-034"];').length, 1);
    assert.equal(bypasses(at, "for (const id of Object.keys(PHOTOS)) {}").length, 1);
    assert.equal(
      bypasses(at, 'import { photo } from "@/src/functions/marketing/photos.function";').length,
      1,
    );
    assert.equal(bypasses(at, "const src = `/photos/${id}.webp`;").length, 1);
    assert.equal(
      bypasses(at, "const hasPhoto = () => true;\nif (hasPhoto(id)) PHOTOS[id];").length,
      1,
    );
    // The checked forms pass.
    assert.deepEqual(
      bypasses(at, `${kit}const meta = hasPhoto(photo) ? PHOTOS[photo] : null;`),
      [],
    );
    assert.deepEqual(
      bypasses(
        at,
        `${kit}if (!hasPhoto(photoId)) return [];\nconst meta = PHOTOS[photoId as PhotoId];`,
      ),
      [],
    );
    assert.deepEqual(
      bypasses(
        at,
        'import { PHOTOS, type PhotoMeta } from "@/src/functions/marketing/photos.function";',
      ),
      [],
    );
  });

  test("the photo kit refuses a child photo, wherever its id comes from (CMS included)", () => {
    const s = read("src/components/land/kit/photo.tsx");
    assert.match(s, /!isChildPhoto\(id\)/);
  });
});
