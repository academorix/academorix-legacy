#!/usr/bin/env node
/**
 * Figentra file contract:
 * Purpose: the voice pipeline — ElevenLabs text-to-speech with word timestamps for every feature × language, loudness
 *          normalised to −14 LUFS (optional music bed at −18 dB), written to public/audio/<lang>/<id>.mp3 + .words.json.
 *          Never fails a render: no key, a free-tier account or a rejected key prints what to do and exits 0.
 * Scope: apps/reels scripts.
 * Owner: docs-governance
 * Secrets: reads ELEVENLABS_API_KEY from the environment only (a human sets it); never logged or written.
 *
 *   node scripts/voice.mjs [f01 f03 …] [--lang en|ar] [--music path/to/bed.mp3] [--force]
 */
import { execFileSync } from "node:child_process";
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
import { alignmentToWords } from "./words.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FFMPEG = existsSync("/opt/homebrew/bin/ffmpeg") ? "/opt/homebrew/bin/ffmpeg" : "ffmpeg";
const MODELS = ["eleven_v3", "eleven_multilingual_v2"];

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const onlyLang = flag("--lang");
const music = flag("--music");
const force = args.includes("--force");
const ids = args.filter((a) => !a.startsWith("--"));

const key = process.env.ELEVENLABS_API_KEY;
if (!key) {
  console.warn(
    "voice: ELEVENLABS_API_KEY is not set — nothing generated.\n" +
      "  A human sets it in their shell (never in a file), then: pnpm --filter @academorix/reels voice\n" +
      "  Without voice, every composition renders on a timed silent track with captions from `onScreen`.",
  );
  process.exit(0);
}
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

/** One TTS call with timestamps; falls back from eleven_v3 to eleven_multilingual_v2 on a model error. */
async function speak(text, voiceId) {
  for (const model of MODELS) {
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/with-timestamps?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: { "xi-api-key": key, "content-type": "application/json" },
        body: JSON.stringify({ text, model_id: model }),
      },
    );
    if (res.ok) return { model, ...(await res.json()) };
    const body = await res.text();
    if (res.status === 402 || body.includes("paid_plan_required")) {
      stopCleanly(
        "ElevenLabs answered 402 paid_plan_required — the account is on the free tier, which cannot use Voice Library " +
          "voices through the API. Upgrade the ElevenLabs plan (Starter or above), then run this again. " +
          "Renders continue on the silent track meanwhile.",
      );
    }
    if (res.status === 401)
      stopCleanly("ElevenLabs rejected the API key (401). Ask the key owner to check it.");
    if (model !== MODELS[MODELS.length - 1] && (res.status === 400 || res.status === 422)) {
      console.warn(
        `voice: ${model} refused (${res.status}); retrying with ${MODELS[MODELS.length - 1]}`,
      );
      continue;
    }
    throw new Error(`ElevenLabs ${res.status}: ${body.slice(0, 300)}`);
  }
  throw new Error("no model accepted the request");
}

/** −14 LUFS integrated, −1 dBTP; with a bed, the music sits 18 dB under and ends with the voice. */
function master(input, output) {
  const norm = "loudnorm=I=-14:TP=-1:LRA=11";
  const argv = music
    ? [
        "-i",
        input,
        "-stream_loop",
        "-1",
        "-i",
        music,
        "-filter_complex",
        `[1:a]volume=-18dB[bed];[0:a][bed]amix=inputs=2:duration=first:dropout_transition=0:normalize=0,${norm}[out]`,
        "-map",
        "[out]",
      ]
    : ["-i", input, "-af", norm];
  execFileSync(FFMPEG, [
    "-y",
    "-loglevel",
    "error",
    ...argv,
    "-ar",
    "48000",
    "-b:a",
    "192k",
    output,
  ]);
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
    const res = await speak(copy.voiceover, voice.id);
    const tmp = mkdtempSync(join(tmpdir(), "reels-voice-"));
    try {
      const raw = join(tmp, "raw.mp3");
      writeFileSync(raw, Buffer.from(res.audio_base64, "base64"));
      master(raw, mp3);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    // loudnorm does not shift timing, so the API's alignment stays valid for the mastered file.
    writeFileSync(
      join(outDir, `${f.id}.words.json`),
      JSON.stringify(alignmentToWords(res.alignment), null, 2) + "\n",
    );
    console.warn(`voice: ${lang}/${f.id}.mp3 (${voice.name}, ${res.model})`);
    made++;
  }
}
console.warn(`voice: ${made} file(s) written to public/audio/`);
