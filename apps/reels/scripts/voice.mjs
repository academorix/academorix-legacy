#!/usr/bin/env node
/**
 * Figentra file contract:
 * Purpose: the voice pipeline — Amazon Polly text-to-speech (via the aws CLI) with word timings for every feature ×
 *          language, loudness normalised to −15 LUFS (voice only), written to
 *          public/audio/<lang>/<id>.mp3 + .words.json. Never fails a render: an expired AWS login prints what to do
 *          and exits 0. `--music <file>` masters a bed to −20 LUFS as public/music/bed.mp3; FeatureReel mixes it
 *          (ducked under the voice, faded in and out).
 * Scope: apps/reels scripts.
 * Owner: docs-governance
 * Secrets: none in code; the aws CLI uses the human's SSO login (AWS_PROFILE, default `academorix`).
 *
 *   node scripts/voice.mjs [f01 f03 …] [--lang en|ar] [--music path/to/bed.mp3] [--force]
 */
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { marksToWords, silencesToWords } from "./words.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FFMPEG = existsSync("/opt/homebrew/bin/ffmpeg") ? "/opt/homebrew/bin/ffmpeg" : "ffmpeg";
const PROFILE = process.env.AWS_PROFILE ?? "academorix";
const REGION = "us-east-1"; // generative voices are offered here

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const onlyLang = flag("--lang");
const music = flag("--music");
const force = args.includes("--force");
const ids = args.filter((a) => !a.startsWith("--"));

if (music && !existsSync(music)) {
  console.error(`voice: music bed not found: ${music}`);
  process.exit(1);
}

const voices = JSON.parse(readFileSync(join(root, "voices.json"), "utf8"));
const featureDir = join(root, "content/features");
const features = readdirSync(featureDir)
  .filter((f) => /^f\d{2}-[a-z0-9-]+\.json$/.test(f))
  .map((f) => JSON.parse(readFileSync(join(featureDir, f), "utf8")))
  .filter((f) => !ids.length || ids.includes(f.id));

/** Stops the whole run with exit 0 (the account, not the content, is the problem). */
function stopCleanly(message) {
  console.warn(`voice: ${message}`);
  process.exit(0);
}

/** One Polly call; stops cleanly when the AWS login has expired. */
function polly(voice, text, format, out) {
  try {
    execFileSync("aws", [
      "polly", "synthesize-speech", "--profile", PROFILE, "--region", REGION,
      "--engine", voice.engine, "--voice-id", voice.id, "--language-code", voice.language,
      "--output-format", format, ...(format === "json" ? ["--speech-mark-types", "word"] : []),
      "--text", text, out,
    ], { stdio: ["ignore", "ignore", "pipe"] });
  } catch (err) {
    const msg = String(err.stderr ?? err.message);
    if (/expired|token|credentials|login/i.test(msg))
      stopCleanly(`the AWS login for profile "${PROFILE}" has expired: run \`aws login --profile ${PROFILE}\`, then this again.`);
    throw new Error(`polly: ${msg.slice(0, 300)}`, { cause: err });
  }
}

/** Writes Polly's audio to `raw` and returns word timings: speech marks for neural voices, audio pauses for generative. */
function speak(text, voice, raw, tmp) {
  polly(voice, text, "mp3", raw);
  if (voice.engine !== "generative") {
    const marksFile = join(tmp, "marks.json");
    polly(voice, text, "json", marksFile);
    const marks = readFileSync(marksFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    return marksToWords(marks, text);
  }
  const r = spawnSync(FFMPEG, ["-i", raw, "-af", "silencedetect=noise=-35dB:d=0.15", "-f", "null", "-"], { encoding: "utf8" });
  const log = r.stderr;
  const dur = /Duration: (\d+):(\d+):([\d.]+)/.exec(log);
  const endMs = dur ? ((+dur[1] * 60 + +dur[2]) * 60 + +dur[3]) * 1000 : 0;
  const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => +m[1] * 1000);
  const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1] * 1000);
  const silences = starts.map((startMs, k) => ({ startMs, endMs: ends[k] ?? endMs }));
  return silencesToWords(silences, endMs, text);
}

/** Loudness-normalises `input` to `lufs` integrated, −1 dBTP, 48 kHz. */
function master(input, output, lufs) {
  execFileSync(FFMPEG, [
    "-y",
    "-loglevel",
    "error",
    "-i",
    input,
    "-af",
    `loudnorm=I=${lufs}:TP=-1:LRA=11`,
    "-ar",
    "48000",
    "-b:a",
    "192k",
    output,
  ]);
}

// The bed's level is fixed here so FeatureReel's ducking gains (BED_UNDER / BED_END) hold for any track.
if (music) {
  mkdirSync(join(root, "public/music"), { recursive: true });
  master(music, join(root, "public/music/bed.mp3"), -20);
  console.warn("voice: public/music/bed.mp3 (−20 LUFS)");
}

let made = 0;
for (const f of features) {
  for (const lang of ["en", "ar"]) {
    if (onlyLang && lang !== onlyLang) continue;
    const copy = f[lang];
    const voice = voices[lang]?.[copy?.voice ?? "reel"];
    if (!copy?.voiceover || !voice) {
      console.warn(
        `voice: skip ${f.id} ${lang} (no voiceover or no voice "${copy?.voice ?? "reel"}")`,
      );
      continue;
    }
    const outDir = join(root, "public/audio", lang);
    const mp3 = join(outDir, `${f.id}.mp3`);
    if (existsSync(mp3) && !force) {
      console.warn(`voice: keep ${lang}/${f.id}.mp3 (--force to redo)`);
      continue;
    }
    mkdirSync(outDir, { recursive: true });
    const tmp = mkdtempSync(join(tmpdir(), "reels-voice-"));
    let words;
    try {
      const raw = join(tmp, "raw.mp3");
      words = speak(copy.voiceover, voice, raw, tmp);
      master(raw, mp3, -15);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    // loudnorm does not shift timing, so the timings stay valid for the mastered file.
    writeFileSync(join(outDir, `${f.id}.words.json`), JSON.stringify(words, null, 2) + "\n");
    console.warn(`voice: ${lang}/${f.id}.mp3 (${voice.name}, ${voice.engine})`);
    made++;
  }
}
// Launch film: one clip per section of the LaunchFilm timeline (FILM_AT in Launch.tsx), read from the script's shots.
const FILM_SECTIONS = {
  problem: [1, 2],
  doors: [3, 8, 9],
  hero1: [4],
  hero2: [5],
  hero3: [6],
  hero4: [7],
  close: [10, 11], // the close card and end card together: the Arabic CTA line outruns the 6 s end card alone
};
if (!ids.length || ids.includes("film")) {
  const film = JSON.parse(readFileSync(join(root, "content/launch-film.json"), "utf8"));
  for (const lang of ["en", "ar"]) {
    if (onlyLang && lang !== onlyLang) continue;
    const voice = voices[lang].formal;
    for (const [section, shots] of Object.entries(FILM_SECTIONS)) {
      const mp3 = join(root, "public/audio", lang, `film-${section}.mp3`);
      if (existsSync(mp3) && !force) continue;
      const text = shots.map((n) => film.shots.find((s) => s.n === n)[lang].voiceover).join(" ");
      const tmp = mkdtempSync(join(tmpdir(), "reels-voice-"));
      try {
        const raw = join(tmp, "raw.mp3");
        polly(voice, text, "mp3", raw);
        mkdirSync(dirname(mp3), { recursive: true });
        master(raw, mp3, -15);
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
      made++;
    }
    console.warn(`voice: ${lang} launch film (${Object.keys(FILM_SECTIONS).length} sections)`);
  }
}
console.warn(`voice: ${made} file(s) written to public/audio/`);
