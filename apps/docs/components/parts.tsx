import type { BrandIllustrationName } from "@academorix/brand/illustrations";
import { CircleCheck, Play } from "@gravity-ui/icons";
import { Step as FumadocsStep, Steps as FumadocsSteps } from "fumadocs-ui/components/steps";
import type { ReactNode } from "react";

import { BrandIllustration } from "@/components/brand-illustration";
import { Pictogram } from "@/components/pictogram";
import { CHROME } from "@/lib/chrome-copy";
import { COPY } from "@/lib/copy";
import type { Lang } from "@/lib/i18n";
import { SHOTS, shotExists, type ShotId, type ShotSpec } from "@/lib/shots";

import { LineIcon, type LineIconName } from "./line-icons";

/**
 * The article parts (docs/standards/ui.md; SURFACE-LADDER.md): every part sits on the white
 * surface with one fine edge and no shadow, tinted where it carries a state; no words in pixels (a
 * caption, a label or an alt text always comes from the catalogue in lib/copy.ts or lib/shots.ts).
 * Logical properties only, so Arabic mirrors.
 */

/** The feedback family's statuses a callout can take (ui.md "Feedback": one toast and alert family). */
export type CalloutKind = "tip" | "note" | "warning" | "success" | "danger";

/** Fumadocs' callout types an older article may still use, mapped to ours. */
const KIND_OF: Record<string, CalloutKind> = {
  tip: "tip",
  idea: "tip",
  success: "success",
  note: "note",
  info: "note",
  warning: "warning",
  warn: "warning",
  error: "danger",
  danger: "danger",
};

const ICONS: Record<CalloutKind, LineIconName> = {
  tip: "bulb",
  note: "info",
  warning: "warn",
  success: "done",
  danger: "danger",
};

/** The word a callout carries when the article gives it no title. */
function calloutWord(lang: Lang, kind: CalloutKind): string {
  const parts = COPY[lang].parts;
  if (kind === "success") return CHROME[lang].callout.success;
  if (kind === "danger") return CHROME[lang].callout.danger;
  return parts[kind];
}

/**
 * A callout (MDX `<Callout>`, replacing Fumadocs' default in the MDX components map), drawn in the
 * feedback family (Help canvas v3 `.hp-call`): a soft tint of its status, ONE edge all the way round,
 * the icon at the start, then the title (the article's, else the status word) and the text. Never a
 * side bar; a status is never colour alone (the icon and the word say it).
 */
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
  return (
    <aside
      className="help-callout"
      data-kind={resolved}
      role={resolved === "warning" || resolved === "danger" ? "note" : undefined}
    >
      <LineIcon className="help-callout-icon" name={ICONS[resolved]} size={20} strokeWidth={2.2} />
      <div className="help-callout-body">
        <p className="help-callout-title">{title ?? calloutWord(lang, resolved)}</p>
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

/**
 * A numbered list of steps: Fumadocs' `Steps` (`fumadocs-ui/components/steps`, the `fd-steps` /
 * `fd-step` counter rail), themed as the boards' rail (styles/globals.css). Each `Step` keeps its
 * `title`, so the articles stay as they are; a step may hold a `Screenshot`.
 */
export function Steps({ children }: { children: ReactNode }) {
  return <FumadocsSteps>{children}</FumadocsSteps>;
}

export function Step({ title, children }: { title?: ReactNode; children?: ReactNode }) {
  return (
    <FumadocsStep>
      {title ? <h3 className="help-step-title">{title}</h3> : null}
      <div className="help-step-body">{children}</div>
    </FumadocsStep>
  );
}

/** The words of a capture the guide-frame rules decide about (Help canvas v3, brand check 29 Nov). */
export interface ShotPlan {
  /** The language whose capture shows (Russian readers see the English capture until theirs exist). */
  shotLang: Lang;
  light: boolean;
  /** False until the dark capture of the same sample-academy screen exists: dark shows the drawing. */
  dark: boolean;
  /** App captures sit in the phone frame, console captures in the browser window. */
  frame: "phone" | "console";
}

export function shotPlan(
  lang: Lang,
  id: ShotId,
  exists: (lang: Lang, mode: "light" | "dark", id: ShotId) => boolean = shotExists,
): ShotPlan {
  const shot: ShotSpec = SHOTS[id];
  const shotLang: Lang = exists(lang, "light", id) ? lang : "en";
  return {
    shotLang,
    light: exists(shotLang, "light", id),
    dark: exists(shotLang, "dark", id),
    frame: shot.app === "mobile" ? "phone" : "console",
  };
}

/**
 * A real capture of the console or the app, made by script from the sample academy
 * (scripts/screenshots.mjs, scripts/app-shots.mjs), per language and per colour mode. Caption and
 * alt text come from the catalogue (lib/shots.ts). The guide-frame rules (Help canvas v3):
 * the capture sits whole in the ONE 16:9 guide frame and is never clipped (it is fitted, never
 * cropped or stretched; a region capture ends at its element's edges, `focus` in the catalogue);
 * an app capture takes the phone frame kind; and until the dark capture of the same screen exists,
 * the dark theme shows the guide's brand illustration instead of the light capture.
 */
export function Screenshot({
  lang,
  id,
  picture = "onboarding",
}: {
  lang: Lang;
  id: ShotId;
  /** The guide's illustration (lib/guides.ts): the dark theme's stand-in until a dark capture exists. */
  picture?: BrandIllustrationName;
}) {
  const plan = shotPlan(lang, id);
  // A published page never shows an empty frame: without its capture the figure is left out. The
  // "not available yet" block shows only in development, so the missing capture is seen and fixed.
  if (!plan.light && process.env.NODE_ENV === "production") return null;
  return <ShotFigure id={id} lang={lang} picture={picture} plan={plan} />;
}

/** The figure of a capture, drawn from its plan (`shotPlan`). */
export function ShotFigure({
  lang,
  id,
  picture,
  plan,
}: {
  lang: Lang;
  id: ShotId;
  picture: BrandIllustrationName;
  plan: ShotPlan;
}) {
  const shot: ShotSpec = SHOTS[id];
  const caption = shot.caption[lang] ?? shot.caption.en;
  const alt = shot.alt[lang] ?? shot.alt.en;
  const capture = (mode: "light" | "dark") => (
    <img
      alt={alt}
      className="help-capture"
      height={shot.height}
      loading="lazy"
      src={`/shots/${plan.shotLang}/${mode}/${id}.png`}
      width={shot.width}
    />
  );
  const holder = plan.frame === "phone" ? "help-frame-phone" : "help-shot-window";
  return (
    <figure className="help-figure">
      <span className="help-frame" data-kind={plan.frame} data-shot="">
        {plan.light ? (
          <>
            <span className={`${holder} dark:hidden`} data-theme="light">
              <span className="help-frame-screen">{capture("light")}</span>
            </span>
            {plan.dark ? (
              <span className={`${holder} hidden dark:flex`} data-theme="dark">
                <span className="help-frame-screen">{capture("dark")}</span>
              </span>
            ) : (
              <span
                className="hidden size-full items-center justify-center dark:flex"
                data-theme="dark"
              >
                <BrandIllustration className="w-[40%] max-w-48" name={picture} />
                <span className="sr-only">{alt}</span>
              </span>
            )}
          </>
        ) : (
          <span className="flex items-center justify-center gap-2 p-10 text-sm text-fd-muted-foreground">
            <Pictogram name="ui-info" size={16} />
            {COPY[lang].parts.screenshotMissing}
          </span>
        )}
      </span>
      <figcaption className="help-cap">
        <span aria-hidden className="help-bars">
          <i />
          <i />
          <i />
        </span>
        <span>{caption}</span>
      </figcaption>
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
