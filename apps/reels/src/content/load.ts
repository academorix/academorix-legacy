/**
 * Figentra file contract:
 * Purpose: load and validate the content (features, launch film) at bundle time, and resolve per-render media at
 *          metadata time: capture clips (manifest, per language; never a stand-in screen), the voice track and its word timings.
 *          Invalid content fails the bundle with the zod error; missing media never fails a render.
 * Scope: apps/reels content.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { staticFile } from "remotion";
import type { DeviceKind, ScreenMedia } from "../components/DeviceFrame";
import type { Lang } from "../brand/theme";
import countdownJson from "../../content/countdown.json";
import launchDayJson from "../../content/launch-day.json";
import launchJson from "../../content/launch.json";
import teaserJson from "../../content/teaser.json";
import {
  type Capture,
  capturesManifestSchema,
  countdownSchema,
  type Feature,
  featureSchema,
  launchDaySchema,
  launchSchema,
  type StoryFrame,
  teaserSchema,
  type WordTiming,
  wordTimingsSchema,
} from "./schema";

const ctx = import.meta.webpackContext("../../content/features", {
  recursive: false,
  regExp: /^\.\/f\d{2}-[a-z0-9-]+\.json$/,
});

/** Every feature file, validated, in `order`. Throws (fails the bundle) on a schema or file-name mismatch. */
export const FEATURES: Feature[] = ctx
  .keys()
  .filter((k) => k.startsWith("./"))
  .map((key) => {
    const parsed = featureSchema.safeParse(ctx(key));
    if (!parsed.success)
      throw new Error(`content/features/${key.slice(2)}: ${parsed.error.message}`);
    const f = parsed.data;
    if (key !== `./${f.id}-${f.slug}.json`) {
      throw new Error(`content/features/${key.slice(2)}: file name must be ${f.id}-${f.slug}.json`);
    }
    return f;
  })
  .sort((a, b) => a.order - b.order);

/** Launch film + teaser content (content/launch.json). */
export const LAUNCH_CONTENT = launchSchema.parse(launchJson);

/** `f01-one-system` — the key used in composition ids, render paths and the CLI. */
export const featureKey = (f: Pick<Feature, "id" | "slug">): string => `${f.id}-${f.slug}`;

export type BeatMedia = ScreenMedia & { device: DeviceKind };

/** GET a JSON file from public/ — `undefined` when it does not exist (404) or is not JSON. */
async function fetchJson(path: string, signal?: AbortSignal): Promise<unknown> {
  try {
    const res = await fetch(staticFile(path), { signal });
    if (!res.ok) return undefined;
    return await res.json();
  } catch {
    return undefined;
  }
}

async function exists(path: string, signal?: AbortSignal): Promise<boolean> {
  try {
    const res = await fetch(staticFile(path), { method: "HEAD", signal });
    return res.ok;
  } catch {
    return false;
  }
}

/** Reads public/captures/manifest.json; an absent or invalid manifest means "no captures yet". */
async function loadCaptures(signal?: AbortSignal): Promise<Capture[]> {
  const parsed = capturesManifestSchema.safeParse(
    await fetchJson("captures/manifest.json", signal),
  );
  if (!parsed.success) return [];
  return parsed.data;
}

/**
 * Resolves `count` screens for a feature in one language, one per clip id: the manifest capture in that language
 * (video before still), or `null` — "no screen" — when the id is `-`, absent, or not captured in that language. `null`
 * renders as a callout, never as an unrelated screen. `ar:<id>` / `en:<id>` pins the capture's language.
 */
export async function resolveMedia(
  clips: string[],
  lang: Lang,
  count: number,
  signal?: AbortSignal,
): Promise<(BeatMedia | null)[]> {
  const captures = await loadCaptures(signal);
  const out: (BeatMedia | null)[] = [];
  for (let i = 0; i < count; i++) {
    const [pin, id] = (clips[i] ?? "-").includes(":")
      ? (clips[i]!.split(":") as [Lang, string])
      : [lang, clips[i] ?? "-"];
    const cap = captures
      .filter((c) => c.id === id && c.lang === pin)
      .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "video" ? -1 : 1))[0];
    out.push(
      cap && (await exists(`captures/${cap.file}`, signal))
        ? {
            src: `captures/${cap.file}`,
            kind: cap.kind,
            w: cap.w,
            h: cap.h,
            device: cap.surface === "console" ? "laptop" : "phone",
          }
        : null,
    );
  }
  return out;
}

/** The voice track for a feature: the mp3 + its word timings, or `null` (silent track + onScreen captions). */
export async function resolveVoice(
  id: string,
  lang: Lang,
  signal?: AbortSignal,
): Promise<{ src: string; words: WordTiming[]; durationMs: number } | null> {
  const src = `audio/${lang}/${id}.mp3`;
  if (!(await exists(src, signal))) return null;
  const parsed = wordTimingsSchema.safeParse(
    await fetchJson(`audio/${lang}/${id}.words.json`, signal),
  );
  const words = parsed.success ? parsed.data : [];
  const durationMs = words.length ? words[words.length - 1]!.endMs : 0;
  return { src, words, durationMs };
}

/** Launch-film voice clips that exist: section → `audio/<lang>/film-<section>.mp3`. */
export async function resolveFilmVoice(
  lang: Lang,
  sections: string[],
  signal?: AbortSignal,
): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  for (const s of sections) {
    const src = `audio/${lang}/film-${s}.mp3`;
    if (await exists(src, signal)) found[s] = src;
  }
  return found;
}

/** The music bed (public/music/bed.mp3, written by `voice --music`), or `null` when absent. */
export async function resolveMusic(signal?: AbortSignal): Promise<string | null> {
  return (await exists("music/bed.mp3", signal)) ? "music/bed.mp3" : null;
}

const TEASER = teaserSchema.parse(teaserJson);
const COUNTDOWN = countdownSchema.parse(countdownJson);
const LAUNCH_DAY = launchDaySchema.parse(launchDayJson);

/** Text-only story sets: `teaser` (20 Oct), `countdown` (1 Nov), and the launch-day sets (2 Nov) by name. */
export const STORY_SETS: Record<
  string,
  { date: string; time?: string } & Record<Lang, StoryFrame[]>
> = {
  teaser: { date: TEASER.date, en: TEASER.en.stories, ar: TEASER.ar.stories },
  countdown: { date: COUNTDOWN.date, en: COUNTDOWN.en.stories, ar: COUNTDOWN.ar.stories },
  ...Object.fromEntries(
    Object.entries(LAUNCH_DAY.stories).map(([k, v]) => [k, { date: LAUNCH_DAY.date, ...v }]),
  ),
};

/** Text posts: `teaser` 4:5, `countdown` 1:1, `launch` 4:5 (Arabic only, launch-day 21:00). */
export const TEXT_POSTS: Record<
  string,
  { format: "4x5" | "1x1"; date: string } & Partial<Record<Lang, string[]>>
> = {
  teaser: {
    format: "4x5",
    date: TEASER.date,
    en: TEASER.en.post.onScreen,
    ar: TEASER.ar.post.onScreen,
  },
  countdown: {
    format: "1x1",
    date: COUNTDOWN.date,
    en: COUNTDOWN.en.post.onScreen,
    ar: COUNTDOWN.ar.post.onScreen,
  },
  launch: { format: "4x5", date: LAUNCH_DAY.date, ar: LAUNCH_DAY.post.ar.onScreen },
};

/** The 10 s teaser reel's lines (teaser.json `reel.onScreen`). */
export const TEASER_REEL: Record<Lang, string[]> = {
  en: TEASER.en.reel.onScreen,
  ar: TEASER.ar.reel.onScreen,
};
