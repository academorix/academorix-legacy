#!/usr/bin/env node
/**
 * Figentra file contract:
 * Purpose: render the campaign — bundle once, then render compositions to out/<lang>/<format>/<name>.(mp4|png).
 *          Stills (1 frame) become PNG; everything else H.264 MP4 with AAC.
 * Scope: apps/reels scripts.
 * Owner: docs-governance
 * Secrets: forbidden
 *
 *   node scripts/render.mjs all                         every composition
 *   node scripts/render.mjs missing                     every composition whose output file does not exist yet
 *   node scripts/render.mjs one <Comp> <key> <lang>     e.g. one FeatureReel f01-one-system en · one LaunchFilm 16x9 ar
 *                                                       (all slides for FeatureCarousel; key may be omitted: one Teaser en)
 *   node scripts/render.mjs frames <compositionId> <frame,frame,…>   review stills → out/_frames/
 *   node scripts/render.mjs qa <id-regex>              first, middle and last frame of every match → out/_frames/
 */
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { getCompositions, renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { matcher, outputPath } from "./paths.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [mode, ...args] = process.argv.slice(2);
const usage =
  "usage: render.mjs all | missing | one <Comp> [<key>] <lang> | frames <id> <f,f,…> | qa <id-regex>";
if (!["all", "missing", "one", "frames", "qa"].includes(mode ?? "")) {
  console.error(usage);
  process.exit(2);
}

const serveUrl = await bundle({
  entryPoint: join(root, "src/index.ts"),
  publicDir: join(root, "public"),
});
// A busy Mac (other sessions' e2e/CI) can push metadata past Remotion's 30 s default.
const TIMEOUT = 120_000;
const comps = await getCompositions(serveUrl, { timeoutInMilliseconds: TIMEOUT });

/** Renders one composition (by id) to its out/ path. */
async function render(id) {
  const composition = await selectComposition({ serveUrl, id, timeoutInMilliseconds: TIMEOUT });
  const file = outputPath(root, composition);
  mkdirSync(dirname(file), { recursive: true });
  if (composition.durationInFrames === 1) {
    await renderStill({ serveUrl, composition, timeoutInMilliseconds: TIMEOUT, output: file, imageFormat: "png" });
  } else {
    await renderMedia({
      timeoutInMilliseconds: TIMEOUT,
      serveUrl,
      composition,
      codec: "h264",
      audioCodec: "aac",
      crf: 18,
      enforceAudioTrack: true, // silent track when there is no voice: platforms expect an audio stream
      outputLocation: file,
    });
  }
  console.warn(`✓ ${id} → ${file.slice(root.length + 1)}`);
}

if (mode === "qa") {
  const re = new RegExp(args[0] ?? ".");
  mkdirSync(join(root, "out/_frames"), { recursive: true });
  for (const { id } of comps.filter((c) => re.test(c.id))) {
    const composition = await selectComposition({ serveUrl, id, timeoutInMilliseconds: TIMEOUT });
    const n = composition.durationInFrames;
    const picks = n === 1 ? [0] : [Math.min(20, n - 1), Math.floor(n / 2), n - 6];
    for (const frame of picks) {
      const output = join(root, "out/_frames", `${id}@${frame}.png`);
      await renderStill({ serveUrl, composition, timeoutInMilliseconds: TIMEOUT, frame, output, imageFormat: "png" });
    }
    console.warn(`✓ ${id} @ ${picks.join(",")}`);
  }
} else if (mode === "frames") {
  const [id, list = "0"] = args;
  const composition = await selectComposition({ serveUrl, id, timeoutInMilliseconds: TIMEOUT });
  mkdirSync(join(root, "out/_frames"), { recursive: true });
  for (const frame of list.split(",").map(Number)) {
    const output = join(root, "out/_frames", `${id}@${frame}.png`);
    await renderStill({ serveUrl, composition, timeoutInMilliseconds: TIMEOUT, frame, output, imageFormat: "png" });
    console.warn(`✓ ${output}`);
  }
} else {
  let ids = comps.map((c) => c.id);
  if (mode === "missing") {
    ids = comps.filter((c) => !existsSync(outputPath(root, c))).map((c) => c.id);
    console.warn(`${ids.length} of ${comps.length} missing`);
  } else if (mode === "one") {
    const [comp, ...rest] = args;
    if (!comp || !rest.length) {
      console.error(usage);
      process.exit(2);
    }
    const re = matcher(comp, rest);
    const want = [comp, ...rest].join(" ");
    ids = ids.filter((id) => re.test(id));
    if (!ids.length) {
      console.error(`no composition matches ${want}. Known: ${comps.map((c) => c.id).join(", ")}`);
      process.exit(1);
    }
  }
  for (const id of ids) await render(id);
}
