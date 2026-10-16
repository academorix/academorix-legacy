/**
 * Figentra file contract:
 * Purpose: THE content contract for apps/reels — the zod schemas for content/features/fNN-<slug>.json, the launch-film
 *          content, the captures manifest and voice word timings. Every composition is driven from data that passed these.
 * Scope: apps/reels content (consumed by the copy and capture agents too).
 * Owner: docs-governance
 * Secrets: forbidden
 */
import { z } from "zod";

const line = z.string().trim().min(1);

/** Per-language copy for one feature. Arabic is written first-hand (never translated), RTL, Latin digits. */
export const featureLangSchema = z.object({
  /** 0–2 s on-screen hook, set as the kinetic headline (≤ ~40 chars reads best). */
  hook: line,
  /** Exactly three beats, one per device shot; each a short callout line. */
  beats: z.tuple([line, line, line]),
  /** End-card call to action line (the trial button + terms are fixed and added for you). */
  cta: line,
  /** Which voices.json voice reads the voiceover; defaults to `reel` (`family` for parent-facing pieces). */
  voice: z.enum(["reel", "formal", "family"]).optional(),
  /** Script for the voice pipeline (scripts/voice.mjs). */
  voiceover: line,
  /** Caption lines shown when there is no voice track (silent fallback), spread over the beats in order. */
  onScreen: z.array(line).min(1),
  /** Post caption (social copy, not rendered). */
  caption: line,
  /** Hashtags, without or with '#'. The kit recommends at most three. */
  hashtags: z.array(line),
  /** LinkedIn post body (not rendered). */
  linkedin: line,
  /** Five carousel slides. */
  carousel: z.tuple([
    z.object({ title: line, body: line }),
    z.object({ title: line, body: line }),
    z.object({ title: line, body: line }),
    z.object({ title: line, body: line }),
    z.object({ title: line, body: line }),
  ]),
});

/** A pictogram path under public/brand/pictograms, without `.svg` — e.g. `core/attendance`, `programme/team`. */
const pictogramName = z
  .string()
  .regex(/^(core|programme|sport|ui|ui-additions|filled)\/[a-z0-9-]+$/);

/** content/features/fNN-<slug>.json — the file name must be `${id}-${slug}.json`. */
export const featureSchema = z.object({
  /** `f` + two digits, e.g. `f01`; also the audio file stem (audio/<lang>/<id>.mp3). */
  id: z.string().regex(/^f\d{2}$/),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  order: z.number().int().positive(),
  /** Internal feature name (not rendered). */
  feature: line,
  /** Placeholder copy awaiting the copy agent. */
  draft: z.boolean().optional(),
  visuals: z.object({
    /**
     * Capture ids from public/captures/manifest.json, in beat order. `ar:<id>` pins a language; `-` means no screen
     * (the beat is a callout over the feature's illustration). A capture missing in a language renders as `-`.
     */
    clips: z.array(z.string()),
    /** Carousel slides 1–4, same syntax as `clips`; defaults to `clips`. */
    slides: z.array(z.string()).optional(),
    pictogram: pictogramName.optional(),
    /** Spot illustration stem under public/brand/illustrations, e.g. `attendance` (the dark file is used). */
    illustration: z
      .string()
      .regex(/^[a-z-]+$/)
      .optional(),
  }),
  en: featureLangSchema,
  ar: featureLangSchema,
});

export type Feature = z.infer<typeof featureSchema>;
export type FeatureLang = z.infer<typeof featureLangSchema>;

/** public/captures/manifest.json — written by the capture agent. */
export const captureSchema = z.object({
  id: z.string().min(1),
  /** Path relative to public/captures/ (e.g. `en/console-fees.mp4`). */
  file: z.string().min(1),
  lang: z.enum(["en", "ar"]),
  kind: z.enum(["video", "image"]),
  surface: z.enum(["console", "mobile"]),
  w: z.number().int().positive(),
  h: z.number().int().positive(),
  durationMs: z.number().positive().optional(),
  features: z.array(z.string()),
});
export const capturesManifestSchema = z.array(captureSchema);
export type Capture = z.infer<typeof captureSchema>;

/** One spoken word; `audio/<lang>/<id>.words.json` is `WordTiming[]` (scripts/voice.mjs writes it). */
export const wordTimingSchema = z.object({
  text: z.string().min(1),
  startMs: z.number().nonnegative(),
  endMs: z.number().nonnegative(),
});
export const wordTimingsSchema = z.array(wordTimingSchema);
export type WordTiming = z.infer<typeof wordTimingSchema>;

const launchLangSchema = z.object({
  /** The problem, one short line per beat (kinetic, ~2 s each). */
  problem: z.array(line).min(2).max(4),
  /** Intro line for the five doors. */
  doorsTitle: line,
  /** The five ways in (who opens Academorix), each with a pictogram. */
  doors: z.array(z.object({ title: line, body: line, pictogram: pictogramName })).length(5),
  /** One on-screen line per hero feature. */
  heroLines: z.array(line).length(4),
  /** Closing line before the CTA. */
  close: line,
  cta: line,
});

/** content/launch.json — the 60 s launch film and the teaser. `heroes` are 4 feature ids from content/features. */
export const launchSchema = z.object({
  draft: z.boolean().optional(),
  heroes: z.array(z.string().regex(/^f\d{2}$/)).length(4),
  /** One capture id per hero (same syntax as feature `clips`). */
  heroClips: z.array(z.string()).length(4),
  en: launchLangSchema,
  ar: launchLangSchema,
});
export type Launch = z.infer<typeof launchSchema>;
export type LaunchLang = z.infer<typeof launchLangSchema>;

/** One text-only story frame (teaser.json, countdown.json, launch-day.json). `note` carries the ground ("paper"). */
export const storyFrameSchema = z.object({
  onScreen: line,
  note: z.string().optional(),
  /** Added by hand in the app when posting (link, poll, countdown); never drawn. */
  sticker: z.string().optional(),
});
export type StoryFrame = z.infer<typeof storyFrameSchema>;
const frames = z.array(storyFrameSchema).min(1);
const postLines = z.object({ onScreen: z.array(line).min(1).max(2) });

/** content/teaser.json — the pieces rendered from it (the schedule and captions are read by people, not here). */
export const teaserSchema = z.object({
  date: z.string(),
  en: z.object({
    post: postLines,
    stories: frames,
    reel: postLines.extend({ onScreen: z.array(line).min(2) }),
  }),
  ar: z.object({
    post: postLines,
    stories: frames,
    reel: postLines.extend({ onScreen: z.array(line).min(2) }),
  }),
});
/** content/countdown.json */
export const countdownSchema = z.object({
  date: z.string(),
  en: z.object({ post: postLines, stories: frames }),
  ar: z.object({ post: postLines, stories: frames }),
});
/** content/launch-day.json */
export const launchDaySchema = z.object({
  date: z.string(),
  stories: z.record(
    z.string().regex(/^[a-z]+$/),
    z.object({ time: z.string(), en: frames, ar: frames }),
  ),
  post: z.object({ time: z.string(), ar: postLines }),
});
