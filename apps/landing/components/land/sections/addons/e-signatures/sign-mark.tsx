/**
 * The drawn signature of the waiver (a stroke, decorative: the document's words say who signed). It
 * is the one drawing on the e-signatures page: a hand stroke that draws itself in the hero by an
 * SVG dash offset (the allowed exception of the motion rules) and sits finished in the family-app
 * form. Allow-listed in `packages/academorix/cli/src/config/check/illustration-allowlist.json` as a signature (data).
 */
export function SignMark({
  className,
  draw,
  start,
}: {
  className?: string;
  /** The stroke draws itself (the hero); otherwise it sits finished. */
  draw?: boolean;
  /** Sit at the start edge of its box (the document's line) instead of its middle. */
  start?: boolean;
}) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      preserveAspectRatio={start ? "xMinYMid meet" : "xMidYMid meet"}
      viewBox="0 0 240 44"
    >
      <path
        className={draw ? "ao-es-stroke" : undefined}
        d="M6 30c10-22 18-26 22-14s-8 22 4 18 10-20 20-18-2 20 8 18 16-14 22-12-6 14 6 12 20-6 26-10c10-6 18-4 26 0 14 6 38-6 50-8"
        fill="none"
        pathLength={100}
        stroke="var(--foreground)"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2.6}
      />
    </svg>
  );
}
