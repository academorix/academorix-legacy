import type { BrandIllustrationName } from "@academorix/brand/illustrations";

import { BrandIllustration } from "./brand-illustration";

/**
 * The frame every help visual sits in (ACA-2351): one 16:9 box, one corner radius, the brand
 * illustration panel behind a centred drawing, so a guide's thumbnail never crops, stretches or
 * changes size from page to page. Until a real screenshot or clip exists the drawing is the
 * placeholder; `video` adds a play mark and a spoken "video coming soon" label. No word is ever drawn
 * inside the picture (the text beside it carries the meaning), and nothing here is real data:
 * screenshots that replace a drawing use the sample academy only.
 */
export function GuideFrame({
  name,
  video,
  videoLabel = "Video coming soon",
}: {
  name: BrandIllustrationName;
  video?: boolean;
  videoLabel?: string;
}) {
  return (
    <span
      className="relative mt-3 flex aspect-video w-full items-center justify-center overflow-hidden rounded-(--radius) bg-(--illustration-panel)"
      data-guide-frame={video ? "video" : "image"}
    >
      <BrandIllustration className="w-1/2 max-w-48" name={name} />
      {video ? (
        <>
          <span
            aria-hidden
            className="absolute inset-s-3 bottom-3 flex size-9 items-center justify-center rounded-full bg-(--illustration-backdrop)"
          >
            <svg className="ms-0.5 size-4 rtl:-scale-x-100" viewBox="0 0 16 16">
              <path d="M3 1.5v13l11-6.5z" style={{ fill: "var(--illustration-primary)" }} />
            </svg>
          </span>
          <span className="sr-only">{videoLabel}</span>
        </>
      ) : null}
    </span>
  );
}
