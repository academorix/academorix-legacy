/*
 * The one reader of the sign-in art panel's slides (R1-07, map section 7). The panel's content is
 * built in; the Studio's `signInSlide` documents are served by support's public read `GET
 * /public/console-content` (ACA-757, flag `console.content.sanity`), in the same shape
 * (`SignInSlides`), through the `useSignInSlides` hook of `@academorix/api/react`. The console
 * never calls a content service itself: everything goes through `readSignInSlides`, which drops
 * what it cannot draw (an unknown scene), what is not due yet or is over (`from` / `until`), and
 * falls back to the built-in slides when nothing usable is left (an error, an empty answer).
 *
 * Pure: no React, no I/O. The words come from the caller's `translate`.
 */

export type SignInContext = "signin" | "signup";

/** The scenes the console can draw. A slide that names any other scene is skipped. */
export const SIGN_IN_SCENES = [
  "coach",
  "family",
  "front_desk",
  "owner",
  "trial",
  "founding",
] as const;
export type SignInScene = (typeof SIGN_IN_SCENES)[number];

export interface SignInSlide {
  /** Stable id (also the analytics `slide_id`). */
  id: string;
  /** One of the console's built-in scene names; an unknown name is skipped. */
  scene: string;
  title: string;
  body: string;
  /** ISO date: a dated announcement slide shows from this day. */
  from?: string;
  /** ISO date: and until the end of this day. */
  until?: string;
}

export interface SignInSlides {
  slides: SignInSlide[];
}

/** The built-in slides: scene, and the message keys of their words. */
export const BUILT_IN_SLIDES: Record<
  SignInContext,
  readonly { id: string; scene: SignInScene; title: string; body: string }[]
> = {
  signin: [
    {
      id: "coach",
      scene: "coach",
      title: "auth.slide.coach.title",
      body: "auth.slide.coach.body",
    },
    {
      id: "family",
      scene: "family",
      title: "auth.slide.family.title",
      body: "auth.slide.family.body",
    },
    {
      id: "front_desk",
      scene: "front_desk",
      title: "auth.slide.frontDesk.title",
      body: "auth.slide.frontDesk.body",
    },
    {
      id: "owner",
      scene: "owner",
      title: "auth.slide.owner.title",
      body: "auth.slide.owner.body",
    },
  ],
  signup: [
    {
      id: "trial",
      scene: "trial",
      title: "auth.slide.trial.title",
      body: "auth.slide.trial.body",
    },
    {
      id: "founding",
      scene: "founding",
      title: "auth.slide.founding.title",
      body: "auth.slide.founding.body",
    },
  ],
};

export function isKnownScene(scene: string): scene is SignInScene {
  return (SIGN_IN_SCENES as readonly string[]).includes(scene);
}

const DAY = /^\d{4}-\d{2}-\d{2}/;

/** True when `today` (an ISO date) lies inside the slide's `from`..`until` days. */
export function isDue(slide: Pick<SignInSlide, "from" | "until">, today: string): boolean {
  const day = today.slice(0, 10);
  // A date that cannot be read hides the slide: showing it at once, or never retiring it, is worse.
  if (slide.from) {
    if (!DAY.test(slide.from) || day < slide.from.slice(0, 10)) return false;
  }
  if (slide.until) {
    if (!DAY.test(slide.until) || day > slide.until.slice(0, 10)) return false;
  }
  return true;
}

/** The built-in slides of a context, worded by `translate`. */
export function builtInSignInSlides(
  context: SignInContext,
  translate: (key: string) => string,
): SignInSlides {
  return {
    slides: BUILT_IN_SLIDES[context].map((s) => ({
      id: s.id,
      scene: s.scene,
      title: translate(s.title),
      body: translate(s.body),
    })),
  };
}

/**
 * The slides to show. `served` is a response in the `SignInSlides` shape, or nothing; a malformed
 * entry, an unknown scene and a slide outside its dates are skipped; no usable slide left means
 * the built-in ones. Announcement slides only join the sign-in panel (sign-up keeps its offers).
 */
export function readSignInSlides(
  context: SignInContext,
  translate: (key: string) => string,
  today: string,
  served?: unknown,
): SignInSlides {
  const builtIn = builtInSignInSlides(context, translate);
  if (context !== "signin" || typeof served !== "object" || served === null) return builtIn;
  const list = (served as { slides?: unknown }).slides;
  if (!Array.isArray(list)) return builtIn;
  const seen = new Set<string>();
  const slides: SignInSlide[] = [];
  for (const raw of list) {
    if (typeof raw !== "object" || raw === null) continue;
    const s = raw as Partial<SignInSlide>;
    if (
      typeof s.id !== "string" ||
      typeof s.scene !== "string" ||
      typeof s.title !== "string" ||
      typeof s.body !== "string" ||
      !s.title.trim() ||
      !isKnownScene(s.scene) ||
      seen.has(s.id) ||
      !isDue(s, today)
    )
      continue;
    seen.add(s.id);
    slides.push({
      id: s.id,
      scene: s.scene,
      title: s.title,
      body: s.body,
      ...(typeof s.from === "string" ? { from: s.from } : {}),
      ...(typeof s.until === "string" ? { until: s.until } : {}),
    });
  }
  return slides.length ? { slides } : builtIn;
}
