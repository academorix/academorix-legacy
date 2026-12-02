import type { BrandIllustrationName } from "@academorix/brand/illustrations";

import type { FrameKind } from "@/src/functions/guides.function";

import { BrandIllustration } from "../brand-illustration/brand-illustration";
import { PlayIcon } from "../icons/icons";

/** Where a frame is shown: the width changes, the frame never does (src/styles/globals.css). */
export type FrameSize = "thumb" | "card" | "lead" | "step";

/**
 * The ONE frame every help visual sits in (ACA-2351, the UI standard, "Help centre visuals"):
 * a 16:9 box with the 6 px surface corner and the illustration panel behind it. Its content is
 * fitted inside and never cropped or stretched (ACA-2290, ACA-2303), at every size from a 96 px
 * search thumbnail to the 640 px lead of an article.
 *
 * Three kinds: `picture` (a section or a concept), `console` (a browser frame, for guides done in
 * the console) and `phone` (a phone frame, for guides done in the app). `clip` adds a play disc for
 * a guide that gets a short video. Until a real capture exists the guide's brand illustration stands
 * in the frame; no word is drawn inside a picture, the caption beside it carries the meaning.
 * Captures that replace a drawing come from the sample academy only, never a real person.
 *
 * Decorative by default (the title and caption next to it say what it is); `videoLabel` gives a
 * frame on its own, such as an MDX card, a spoken "video coming soon".
 */
export function GuideFrame({
  name,
  kind = "picture",
  clip,
  video,
  videoLabel,
  size = "card",
  className,
}: {
  name: BrandIllustrationName;
  kind?: FrameKind;
  /** A video length ("1:30"), or true: the frame shows a play disc. */
  clip?: string | boolean;
  /** Older spelling of `clip` (the MDX home cards). */
  video?: boolean;
  /** Read by screen readers after a video frame that has no caption beside it. */
  videoLabel?: string;
  size?: FrameSize;
  className?: string;
}) {
  const playable = Boolean(clip || video);
  return (
    <span
      className={["help-frame", className].filter(Boolean).join(" ")}
      data-guide-frame={playable ? "video" : "image"}
      data-kind={kind}
      data-size={size}
    >
      {kind === "console" ? (
        <span aria-hidden className="help-frame-browser">
          <span className="help-frame-bar" dir="ltr">
            <span />
            <span />
            <span />
            <span className="help-frame-address" />
          </span>
          <span className="help-frame-screen">
            <BrandIllustration className="help-frame-drawing" name={name} />
          </span>
        </span>
      ) : kind === "phone" ? (
        <span aria-hidden className="help-frame-phone">
          <span className="help-frame-screen">
            <BrandIllustration className="help-frame-drawing" name={name} />
          </span>
        </span>
      ) : (
        <BrandIllustration className="help-frame-drawing" name={name} />
      )}
      {playable ? (
        <span aria-hidden className="help-frame-play">
          <PlayIcon className="help-frame-play-icon" />
        </span>
      ) : null}
      {playable && videoLabel ? <span className="sr-only">{videoLabel}</span> : null}
    </span>
  );
}
