/**
 * Figentra file contract:
 * Purpose: turn Amazon Polly output into word timings ({ text, startMs, endMs }[]) for the Captions component —
 *          from word speech marks (neural voices) or from the pauses found in the audio (generative voices,
 *          which have no speech marks). Pure, so it is unit-tested.
 * Scope: apps/reels scripts.
 * Owner: docs-governance
 * Secrets: forbidden
 */

/** A word's spoken length when Polly gives only its start; keeps sentence pauses visible to Captions (> 450 ms). */
const estimateMs = (word) => 120 + 70 * word.length;

/**
 * `marks` = Polly word speech marks ({ time, start, end, value }; start/end are UTF-8 byte offsets into `text`).
 * Each word keeps the punctuation that follows it, sliced from `text` up to the next mark.
 */
export function marksToWords(marks, text) {
  const bytes = Buffer.from(text, "utf8");
  return marks.map((m, i) => {
    const next = marks[i + 1];
    const word = bytes
      .subarray(m.start, next ? next.start : bytes.length)
      .toString("utf8")
      .trim();
    const endMs = Math.min(next ? next.time : Infinity, m.time + estimateMs(word));
    return { text: word, startMs: m.time, endMs };
  });
}

/**
 * `silences` = [{ startMs, endMs }] found in the audio (ffmpeg silencedetect), `durationMs` its length. Leading and
 * trailing silence is trimmed; the longest pauses inside become the sentence breaks (one fewer than sentences, so a
 * comma pause never splits a sentence). Words share their sentence's span by character length.
 */
export function silencesToWords(silences, durationMs, text) {
  const sentences = text.split(/(?<=[.!?؟])\s+/).filter(Boolean);
  const lead = silences.find((g) => g.startMs <= 50);
  const tail = silences.find((g) => g.endMs >= durationMs - 50 && g !== lead);
  const from = lead ? lead.endMs : 0;
  const to = tail ? tail.startMs : durationMs;
  if (to <= from) throw new Error("no speech");
  const breaks = silences
    .filter((g) => g !== lead && g !== tail)
    .sort((a, b) => b.endMs - b.startMs - (a.endMs - a.startMs))
    .slice(0, sentences.length - 1)
    .sort((a, b) => a.startMs - b.startMs);
  const spans =
    breaks.length === sentences.length - 1
      ? sentences.map((t, i) => ({
          text: t,
          startMs: i ? breaks[i - 1].endMs : from,
          endMs: i < breaks.length ? breaks[i].startMs : to,
        }))
      : [{ text, startMs: from, endMs: to }];
  return spans.flatMap(({ text: t, startMs, endMs }) => {
    const words = t.split(/\s+/).filter(Boolean);
    const total = words.reduce((n, w) => n + w.length + 1, 0);
    let at = startMs;
    return words.map((w) => {
      const len = ((w.length + 1) / total) * (endMs - startMs);
      const word = { text: w, startMs: Math.round(at), endMs: Math.round(at + len) };
      at += len;
      return word;
    });
  });
}
