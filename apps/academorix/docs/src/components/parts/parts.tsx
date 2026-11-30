import { Bulb, CircleCheck, CircleInfo, Play, TriangleExclamation } from "@gravity-ui/icons";
import type { ReactNode } from "react";

import { Pictogram } from "@/src/components/pictogram/pictogram";
import { COPY, type HelpRole } from "@/src/constants/copy.constant";
import type { Lang } from "@/src/functions/i18n.function";
import { SHOTS, shotExists, type ShotId, type ShotSpec } from "@/src/functions/shots.function";

/**
 * The article parts (the UI standard and its surface ladder): every part sits on the white
 * surface with one fine edge and no shadow, tinted where it carries a state; no words in pixels (a
 * caption, a label or an alt text always comes from the catalogue in src/constants/copy.constant.ts or src/functions/shots.function.ts).
 * Logical properties only, so Arabic mirrors.
 */

type CalloutKind = "tip" | "note" | "warning";

/** Fumadocs' callout types an older article may still use, mapped to ours. */
const KIND_OF: Record<string, CalloutKind> = {
  tip: "tip",
  idea: "tip",
  success: "tip",
  note: "note",
  info: "note",
  warning: "warning",
  warn: "warning",
  error: "warning",
};

const KINDS: Record<CalloutKind, { Icon: typeof Bulb; tint: string; icon: string }> = {
  tip: { Icon: Bulb, tint: "bg-(--accent-soft)", icon: "text-(--accent-soft-foreground)" },
  note: { Icon: CircleInfo, tint: "bg-(--surface-secondary)", icon: "text-fd-muted-foreground" },
  warning: {
    Icon: TriangleExclamation,
    tint: "bg-(--warning-soft)",
    icon: "text-(--warning-soft-foreground)",
  },
};

/** A tip, a note or a warning: a tint, one edge, the icon and the word (never a side bar). */
export function Callout({
  lang,
  kind,
  type,
  title,
  children,
}: {
  lang: Lang;
  kind?: CalloutKind;
  /** Fumadocs' own `type`, so existing articles keep working. */
  type?: string;
  title?: ReactNode;
  children?: ReactNode;
}) {
  const resolved = kind ?? KIND_OF[type ?? "note"] ?? "note";
  const { Icon, tint, icon } = KINDS[resolved];
  const word = COPY[lang].parts[resolved];
  return (
    <aside
      className={`my-6 flex gap-3 rounded-[6px] border border-fd-border p-4 text-sm ${tint}`}
      role={resolved === "warning" ? "note" : undefined}
    >
      <Icon aria-hidden className={`mt-0.5 size-4 shrink-0 ${icon}`} />
      <div className="min-w-0 flex-1 [&>:first-child]:mt-0 [&>:last-child]:mb-0">
        <p className="mb-1 font-semibold">
          {word}
          {title ? <span className="font-medium text-fd-muted-foreground"> · {title}</span> : null}
        </p>
        {children}
      </div>
    </aside>
  );
}

/** The "Before you start" box at the top of a how-to: a list of what the reader needs. */
export function BeforeYouStart({ lang, children }: { lang: Lang; children: ReactNode }) {
  return (
    <section className="my-6 rounded-[6px] border border-fd-border bg-(--surface) p-4">
      <h2 className="mt-0 mb-2 flex items-center gap-2 text-base font-semibold">
        <CircleCheck aria-hidden className="size-4 text-(--mark)" />
        {COPY[lang].parts.beforeYouStart}
      </h2>
      <div className="text-sm [&>:last-child]:mb-0">{children}</div>
    </section>
  );
}

/** "Who this is for": the roles an article is written for, one tag each, at the top. */
export function WhoFor({ lang, roles }: { lang: Lang; roles: HelpRole[] }) {
  const parts = COPY[lang].parts;
  return (
    <div className="not-prose mb-6 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-fd-muted-foreground">{parts.whoFor}</span>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {roles.map((role) => (
          <li
            key={role}
            className="rounded-sm border border-fd-border bg-(--surface) px-2 py-0.5 text-xs font-semibold"
          >
            {parts.roles[role]}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A numbered list of steps; each `Step` may hold a `Screenshot`. */
export function Steps({ children }: { children: ReactNode }) {
  return <ol className="help-steps my-6 list-none p-0">{children}</ol>;
}

export function Step({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <li className="help-step">
      <h3 className="mt-0 mb-2 text-base font-semibold">{title}</h3>
      <div className="[&>:last-child]:mb-0">{children}</div>
    </li>
  );
}

/**
 * A real screenshot of the console or the app, taken by script from the demo world
 * (scripts/screenshots.mjs), per language and per colour mode. Caption and alt text come from the
 * catalogue (src/functions/shots.function.ts). The frame is the app's own window: a white surface, one edge, one soft
 * shadow, no bezel.
 */
export function Screenshot({ lang, id }: { lang: Lang; id: ShotId }) {
  const shot: ShotSpec = SHOTS[id];
  const caption = shot.caption[lang] ?? shot.caption.en;
  const alt = shot.alt[lang] ?? shot.alt.en;
  // Russian readers see the English capture (its words stay English) until Russian ones exist.
  const shotLang: Lang = shotExists(lang, "light", id) ? lang : "en";
  const has = shotExists(shotLang, "light", id);
  // A published page never shows an empty frame: without its capture the figure is left out. The
  // "not available yet" block shows only in development, so the missing capture is seen and fixed.
  if (!has && process.env.NODE_ENV === "production") return null;
  return (
    <figure className="my-6">
      <div className="overflow-hidden rounded-[6px] border border-fd-border bg-(--surface) shadow-(--surface-shadow,0_1px_2px_rgb(0_0_0/0.06))">
        {has ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- a prerendered capture, sized by its own ratio */}
            <img
              alt={alt}
              className="m-0 block h-auto w-full dark:hidden"
              height={shot.height}
              loading="lazy"
              src={`/shots/${shotLang}/light/${id}.png`}
              width={shot.width}
            />
            {/* eslint-disable-next-line @next/next/no-img-element -- a prerendered capture, sized by its own ratio */}
            <img
              alt={alt}
              className="m-0 hidden h-auto w-full dark:block"
              height={shot.height}
              loading="lazy"
              src={`/shots/${shotLang}/dark/${id}.png`}
              width={shot.width}
            />
          </>
        ) : (
          <div
            className="flex items-center justify-center gap-2 p-10 text-sm text-fd-muted-foreground"
            style={{ aspectRatio: `${shot.width} / ${shot.height}` }}
          >
            <Pictogram name="ui-info" size={16} />
            {COPY[lang].parts.screenshotMissing}
          </div>
        )}
      </div>
      <figcaption className="mt-2 text-sm text-fd-muted-foreground">{caption}</figcaption>
    </figure>
  );
}

/**
 * A film. Until it exists: "Video coming soon" over a still from the screen it will show, with a
 * duration slot and a caption. When the film is made, `src` swaps it in through this same part.
 */
export function Video({
  lang,
  still,
  duration,
  src,
  caption,
}: {
  lang: Lang;
  still: ShotId;
  /** The film's length as `m:ss`, shown in the slot. */
  duration: string;
  /** The finished film's address; leave out while it is coming soon. */
  src?: string;
  caption: string;
}) {
  const parts = COPY[lang].parts;
  const shot: ShotSpec = SHOTS[still];
  const shotLang: Lang = shotExists(lang, "light", still) ? lang : "en";
  return (
    <figure className="my-6">
      <div className="relative overflow-hidden rounded-[6px] border border-fd-border bg-(--surface) shadow-(--surface-shadow,0_1px_2px_rgb(0_0_0/0.06))">
        {src ? (
          <video
            className="m-0 block h-auto w-full"
            controls
            poster={`/shots/${shotLang}/light/${still}.png`}
            preload="none"
            src={src}
          />
        ) : (
          <div className="relative" style={{ aspectRatio: `${shot.width} / ${shot.height}` }}>
            {shotExists(shotLang, "light", still) ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element -- a prerendered capture */}
                <img
                  alt=""
                  className="m-0 block h-full w-full object-cover opacity-60 dark:hidden"
                  loading="lazy"
                  src={`/shots/${shotLang}/light/${still}.png`}
                />
                {/* eslint-disable-next-line @next/next/no-img-element -- a prerendered capture */}
                <img
                  alt=""
                  className="m-0 hidden h-full w-full object-cover opacity-60 dark:block"
                  loading="lazy"
                  src={`/shots/${shotLang}/dark/${still}.png`}
                />
              </>
            ) : null}
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
              <span className="flex size-12 items-center justify-center rounded-full bg-(--accent) text-(--accent-foreground)">
                <Play aria-hidden className="size-5 rtl:-scale-x-100" />
              </span>
              <span className="rounded-sm border border-fd-border bg-(--surface) px-2 py-1 text-xs font-semibold">
                {parts.videoSoon}
              </span>
            </div>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 border-t border-fd-border px-4 py-2 text-sm">
          <span className="min-w-0 flex-1">{caption}</span>
          <span className="shrink-0 tabular-nums text-fd-muted-foreground" dir="ltr">
            {duration}
          </span>
        </div>
      </div>
    </figure>
  );
}
