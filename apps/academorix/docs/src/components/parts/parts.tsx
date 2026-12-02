import { CircleCheck, Play } from "@gravity-ui/icons";
import { Step as FumadocsStep, Steps as FumadocsSteps } from "fumadocs-ui/components/steps";
import { Children, cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";

import { Pictogram } from "@/src/components/pictogram/pictogram";
import { CHROME } from "@/src/functions/chrome-copy";
import { COPY } from "@/src/constants/copy.constant";
import type { Lang } from "@/src/functions/i18n.function";
import { SHELL } from "@/src/functions/shell-copy";
import {
  SHOTS,
  shotExists,
  type ShotId,
  type ShotRegion,
  type ShotSpec,
} from "@/src/functions/shots.function";

import { FigureFold } from "../brand-illustration/figure-fold";
import { LineIcon, type LineIconName } from "../brand-illustration/line-icons";

/**
 * The article parts (the UI standard and its surface ladder): every part sits on the white
 * surface with one fine edge and no shadow, tinted where it carries a state; no words in pixels (a
 * caption, a label or an alt text always comes from the catalogue in src/constants/copy.constant.ts or src/functions/shots.function.ts).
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
      <LineIcon className="help-callout-icon" name={ICONS[resolved]} />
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
    <section className="help-box help-before">
      <h2 className="help-box-title">
        <CircleCheck aria-hidden className="help-ic help-box-mark" />
        {COPY[lang].parts.beforeYouStart}
      </h2>
      <div className="help-box-body">{children}</div>
    </section>
  );
}

/**
 * A numbered list of steps: Fumadocs' `Steps` (`fumadocs-ui/components/steps`, the `fd-steps` /
 * `fd-step` blocks), drawn as Help Centre style v2's numbered step (apps/academorix/docs/src/internal/standards/ui.md "Numbered
 * step"): each step opens with the eyebrow "STEP n" after the slanted tick, then its H3 and text; no
 * circles, no numbered discs, no rail. The number is counted here and the word comes from the
 * catalogue (Latin digits in every language), so screen readers hear it too. Each `Step` keeps its
 * `title`, so the articles stay as they are; a step may hold a `Figure`.
 */
export function Steps({ lang, children }: { lang: Lang; children: ReactNode }) {
  const steps = Children.toArray(children).filter(
    (child): child is ReactElement<{ n?: number; lang?: Lang }> => isValidElement(child),
  );
  return (
    <FumadocsSteps>{steps.map((step, i) => cloneElement(step, { n: i + 1, lang }))}</FumadocsSteps>
  );
}

export function Step({
  title,
  n,
  lang,
  children,
}: {
  title?: ReactNode;
  /** The step's number, given by `Steps`. */
  n?: number;
  lang?: Lang;
  children?: ReactNode;
}) {
  return (
    <FumadocsStep>
      {n !== undefined && lang ? (
        <p className="help-step-eyebrow">
          <span aria-hidden className="help-tick" />
          {SHELL[lang].step.replace("{n}", String(n))}
        </p>
      ) : null}
      {title ? <h3 className="help-step-title">{title}</h3> : null}
      <div className="help-step-body">{children}</div>
    </FumadocsStep>
  );
}

/** Which captures of a shot exist, for the figure (the screenshot pipeline's manifest). */
export interface ShotPlan {
  /** The language whose capture shows (Russian readers see the English capture until theirs exist). */
  shotLang: Lang;
  light: boolean;
  /** Whether the dark capture of the same sample-academy screen exists. */
  dark: boolean;
  /** Whether the capture is of the app (a phone screen) or of the console. */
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

/** The tallest a figure's stage grows before the capture is cut at its bottom edge (CSS px). */
export const STAGE_MAX = 420;

/** Where the fragment starts inside the capture, and how tall the stage is, for a region. */
export function stageBox(
  shot: Pick<ShotSpec, "width" | "height">,
  region: ShotRegion | undefined,
): { x: number; y: number; width: number; height: number } {
  const x = region?.x ?? 0;
  const y = region?.y ?? 0;
  const tall = region?.height ?? shot.height - y;
  return { x, y, width: shot.width - x, height: Math.min(tall, STAGE_MAX) };
}

/**
 * A figure (MDX `<Figure shot region>`; `<Screenshot id>` is its older name): Help Centre style v2's
 * help figure (apps/academorix/docs/src/internal/standards/ui.md "Help figure"). A real capture of the console or the app, made
 * by script from the sample academy per language and per theme (scripts/screenshots.mjs,
 * scripts/app-shots.mjs; ACA-2688), sits on the stage (`surface`, one edge, 16 px corners, the faint
 * dot grid, 24 px in at the top and the inline start). The fragment wears the calm frame at scale 1,
 * starts at its region's first line (`regions` in lib/shots.catalogue.json) and bleeds off the
 * stage's bottom and inline-end edges, cut straight there. Under it the caption: the slanted bars,
 * the catalogue's bold line, then the article's own muted line. No illustration stands in for a
 * capture: the dark theme shows the dark capture, else the light one; and a published page leaves a
 * figure out until its capture exists.
 */
export function Figure({
  lang,
  shot: id,
  region,
  children,
}: {
  lang: Lang;
  shot: ShotId;
  /** A region named under the shot's `regions` in the catalogue; the whole capture without one. */
  region?: string;
  /** The muted line after the caption's bold line. */
  children?: ReactNode;
}) {
  const plan = shotPlan(lang, id);
  // The "not available yet" block shows only in development, so the missing capture is seen and fixed.
  if (!plan.light && process.env.NODE_ENV === "production") return null;
  return (
    <FigureStage id={id} lang={lang} plan={plan} region={region}>
      {children}
    </FigureStage>
  );
}

/** The stage of a figure, drawn from its plan (`shotPlan`). */
export function FigureStage({
  lang,
  id,
  plan,
  region,
  children,
}: {
  lang: Lang;
  id: ShotId;
  plan: ShotPlan;
  region?: string;
  children?: ReactNode;
}) {
  const shot: ShotSpec = SHOTS[id];
  const caption = shot.caption[lang] ?? shot.caption.en;
  const alt = shot.alt[lang] ?? shot.alt.en;
  const box = stageBox(shot, region ? shot.regions?.[region] : undefined);
  const capture = (mode: "light" | "dark") => (
    <img
      alt={alt}
      className="help-capture"
      data-theme={plan.dark ? mode : undefined}
      height={shot.height}
      loading="lazy"
      src={`/shots/${plan.shotLang}/${mode}/${id}.png`}
      style={{ marginInlineStart: -box.x, marginBlockStart: -box.y }}
      width={shot.width}
    />
  );
  return (
    <FigureFold label={COPY[lang].parts.showPicture}>
      <div className="help-stage" data-kind={plan.frame}>
        {plan.light ? (
          <div className="help-frag" style={{ width: box.width, height: box.height }}>
            {capture("light")}
            {plan.dark ? capture("dark") : null}
          </div>
        ) : (
          <span className="help-frame-missing">
            <Pictogram name="ui-info" />
            {COPY[lang].parts.screenshotMissing}
          </span>
        )}
      </div>
      <figcaption className="help-cap">
        <span aria-hidden className="help-bars">
          <i />
          <i />
          <i />
        </span>
        <span>
          <b>{caption}</b>
          {children ? <> {children}</> : null}
        </span>
      </figcaption>
    </FigureFold>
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
  const light = shotExists(shotLang, "light", still);
  // The dark still shows only once its own capture exists (the guide-frame rule); until then the
  // dark theme shows the "coming soon" card on the plain surface, never the light capture.
  const dark = shotExists(shotLang, "dark", still);
  return (
    <figure className="help-video">
      <div className="help-video-card">
        {src ? (
          <video
            className="help-video-film"
            controls
            poster={`/shots/${shotLang}/light/${still}.png`}
            preload="none"
            src={src}
          />
        ) : (
          <div
            className="help-video-still"
            style={{ aspectRatio: `${shot.width} / ${shot.height}` }}
          >
            {light ? (
              <img
                alt=""
                className="help-video-img"
                data-theme="light"
                loading="lazy"
                src={`/shots/${shotLang}/light/${still}.png`}
              />
            ) : null}
            {dark ? (
              <img
                alt=""
                className="help-video-img"
                data-theme="dark"
                loading="lazy"
                src={`/shots/${shotLang}/dark/${still}.png`}
              />
            ) : null}
            <div className="help-video-soon">
              <span className="help-video-play">
                <Play aria-hidden className="help-ic" data-dir="" />
              </span>
              <span className="help-video-tag">{parts.videoSoon}</span>
            </div>
          </div>
        )}
        <div className="help-video-foot">
          <span className="help-video-caption">{caption}</span>
          <span className="help-video-time" dir="ltr">
            {duration}
          </span>
        </div>
      </div>
    </figure>
  );
}
