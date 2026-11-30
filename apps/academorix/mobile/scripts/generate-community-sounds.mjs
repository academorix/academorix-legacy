#!/usr/bin/env node
/*
 * Writes the three Community UI sounds (spec 055) and the three gate scanner sounds (spec 057
 * V.28) as 16-bit PCM mono WAV files into `assets/sounds/`. Synthesised here from sine tones, so there is no downloaded or licensed audio.
 *
 *   node scripts/generate-community-sounds.mjs
 *
 * react: a soft 60 ms blip. send: an 80 ms rising two-tone. live: a 150 ms chime.
 * scan-success: a rising two-note chime. scan-warning: one mid note. scan-error: two low notes.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RATE = 22050;
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "assets", "sounds");

/** Samples of one tone: a short linear attack (no click), then an exponential decay. */
function tone({ hz, ms, gain, partials = [[1, 1]], attackMs = 4, decay = 5 }) {
  const n = Math.round((RATE * ms) / 1000);
  const attack = Math.max(1, Math.round((RATE * attackMs) / 1000));
  const s = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    const env = Math.min(1, i / attack) * Math.exp((-decay * i) / n) * Math.min(1, (n - i) / 60);
    let v = 0;
    for (const [mult, amp] of partials) v += amp * Math.sin(2 * Math.PI * hz * mult * t);
    s[i] = v * env * gain;
  }
  return s;
}

const concat = (...parts) => {
  const all = new Float64Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
};

function wav(samples) {
  const data = Buffer.alloc(samples.length * 2);
  samples.forEach((v, i) =>
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), i * 2),
  );
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); // PCM
  head.writeUInt16LE(1, 22); // mono
  head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

const sounds = {
  react: tone({ hz: 880, ms: 60, gain: 0.45, decay: 4 }),
  send: concat(
    tone({ hz: 660, ms: 40, gain: 0.42, decay: 2.5 }),
    tone({ hz: 990, ms: 40, gain: 0.42, decay: 3.5 }),
  ),
  live: tone({
    hz: 1046.5,
    ms: 150,
    gain: 0.4,
    partials: [
      [1, 1],
      [1.5, 0.5],
      [2, 0.25],
    ],
    attackMs: 6,
    decay: 4,
  }),
  // Gate scanner (src/functions/scanner-sound.function.ts): distinct by pitch and rhythm, never by volume alone.
  "scan-success": concat(
    tone({ hz: 784, ms: 70, gain: 0.45, decay: 2.5 }),
    tone({
      hz: 1175,
      ms: 120,
      gain: 0.45,
      partials: [
        [1, 1],
        [2, 0.2],
      ],
      decay: 3.5,
    }),
  ),
  "scan-warning": tone({
    hz: 587,
    ms: 160,
    gain: 0.45,
    partials: [
      [1, 1],
      [2, 0.3],
    ],
    decay: 3,
  }),
  "scan-error": concat(
    tone({
      hz: 330,
      ms: 110,
      gain: 0.5,
      partials: [
        [1, 1],
        [3, 0.2],
      ],
      decay: 2,
    }),
    new Float64Array(Math.round(RATE * 0.05)),
    tone({
      hz: 262,
      ms: 160,
      gain: 0.5,
      partials: [
        [1, 1],
        [3, 0.2],
      ],
      decay: 2.5,
    }),
  ),
};

mkdirSync(out, { recursive: true });
for (const [name, samples] of Object.entries(sounds)) {
  const file = join(out, `${name}.wav`);
  const bytes = wav(samples);
  writeFileSync(file, bytes);
  console.log(`${name}.wav  ${bytes.length} bytes`);
}
