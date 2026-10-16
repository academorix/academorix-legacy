/**
 * Figentra file contract:
 * Purpose: load and validate the content (features, launch film) at bundle time, and resolve per-render media at
 *          metadata time: capture clips (manifest → kit fallback screens), the voice track and its word timings.
 *          Invalid content fails the bundle with the zod error; missing media never fails a render.
 * Scope: apps/reels content.
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { staticFile } from "remotion";
import type { DeviceKind, ScreenMedia } from "../components/DeviceFrame";
import type { Lang } from "../brand/theme";
import launchJson from "../../content/launch.json";
import {
  type Capture,
  capturesManifestSchema,
  type Feature,
  featureSchema,
  launchSchema,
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

export type BeatMedia = ScreenMedia & { device: DeviceKind; fallback: boolean };

type Fallback = { key: string; file: string; w: number; h: number; device: DeviceKind };
const PHONE: [number, number] = [780, 1688];
const IPHONE: [number, number] = [1206, 2622];
const web = (lang: Lang, key: string, [w, h]: [number, number], device: DeviceKind): Fallback => ({
  key,
  file: `captures-fallback/web-ui/${lang}/${key}.png`,
  w,
  h,
  device,
});
/** The kit's web-ui (EN + AR, dark) and as-built (EN iPhone) screens, used while a capture is missing. */
const FALLBACKS: Record<Lang, Fallback[]> = {
  en: [
    web("en", "m-home", PHONE, "phone"),
    web("en", "dashboard", [1440, 1033], "laptop"),
    web("en", "m-schedule", PHONE, "phone"),
    web("en", "schedule", [1440, 900], "laptop"),
    web("en", "m-check-in", PHONE, "phone"),
    web("en", "athletes", [1440, 947], "laptop"),
    web("en", "m-payments", PHONE, "phone"),
    web("en", "payments", [1440, 900], "laptop"),
    ...[
      "iphone-coach-today-ai-brief",
      "iphone-family-home-ai",
      "iphone-coach-profile-ai-summary",
      "iphone-family-assistant-sheet",
      "iphone-card-tier-gold",
      "iphone-special-card-player-of-match",
    ].map((key) => ({
      key,
      file: `captures-fallback/as-built/${key}.png`,
      w: IPHONE[0],
      h: IPHONE[1],
      device: "phone" as const,
    })),
  ],
  ar: [
    web("ar", "m-home", PHONE, "phone"),
    web("ar", "dashboard", [1440, 1126], "laptop"),
    web("ar", "m-schedule", PHONE, "phone"),
    web("ar", "schedule", [1440, 900], "laptop"),
    web("ar", "m-check-in", PHONE, "phone"),
    web("ar", "athletes", [1440, 1036], "laptop"),
    web("ar", "m-payments", PHONE, "phone"),
    web("ar", "payments", [1440, 943], "laptop"),
  ],
};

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
 * Resolves `count` screens for a feature in one language: each clip id from the manifest (file present under
 * captures/<lang>/), else a kit screen with that key (e.g. `m-check-in`), else the next kit screen in rotation.
 */
export async function resolveMedia(
  clips: string[],
  lang: Lang,
  count: number,
  seed: number,
  signal?: AbortSignal,
): Promise<BeatMedia[]> {
  const captures = await loadCaptures(signal);
  const pool = FALLBACKS[lang];
  const out: BeatMedia[] = [];
  for (let i = 0; i < count; i++) {
    const id = clips[i];
    const cap = id ? captures.find((c) => c.id === id) : undefined;
    if (cap && (await exists(`captures/${lang}/${cap.file}`, signal))) {
      out.push({
        src: `captures/${lang}/${cap.file}`,
        kind: cap.kind,
        w: cap.w,
        h: cap.h,
        device: cap.surface === "console" ? "laptop" : "phone",
        fallback: false,
      });
      continue;
    }
    const named = id ? pool.find((f) => f.key === id) : undefined;
    const fb = named ?? pool[(seed + i) % pool.length]!;
    out.push({ src: fb.file, kind: "image", w: fb.w, h: fb.h, device: fb.device, fallback: true });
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
