/**
 * The verification mark (board VerifiedMarks; ui.md "Verification marks"): one slanted shield with
 * four meanings, drawn from tokens with a clip path (`.vf-vm`, src/styles/land/verification.css).
 *
 * - `academy`  the solid shield with a crest band (Verified academy)
 * - `coach`    solid (Verified coach)
 * - `identity` hollow (Identity checked); `guardian` borrows it (Guardian verified, owner question 2)
 * - `cert`     solid with a star and two ribbon tails (the certificate seal)
 *
 * Decorative: the mark's name always shows beside it, so the shield is `aria-hidden`. It never
 * mirrors in right to left (the lean is in the clip path, not a transform). Grass green with a white
 * check on light, lime with an ink check on dark; the ring takes `--vf-ring` (the surface under it).
 */
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type { VerifyMarkKind } from "@/src/constants/marketing/content";

export type VerifyMarkDrawing = VerifyMarkKind | "cert";

const SHAPE: Record<VerifyMarkDrawing, string> = {
  academy: "academy",
  coach: "",
  identity: "hollow",
  guardian: "hollow",
  cert: "cert",
};

export function VerifyMark({
  kind,
  size = 20,
  className,
}: {
  kind: VerifyMarkDrawing;
  /** Width and height in px (12 to 72). */
  size?: number;
  className?: string;
}) {
  const s = Math.min(Math.max(size, 12), 72);
  const shield = (
    <span
      aria-hidden="true"
      className={cn("vf-vm", SHAPE[kind], kind !== "cert" && className)}
      style={{ "--vf-s": `${s}px` } as CSSProperties}
    >
      {kind === "cert" ? (
        <svg viewBox="0 0 24 24">
          <path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.3l-5.9 3.2 1.2-6.5L2.5 9.4l6.6-.9z" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24">
          <polyline points="5,12 10,17 19,7" />
        </svg>
      )}
    </span>
  );
  if (kind !== "cert") return shield;
  return (
    <span aria-hidden="true" className={cn("vf-seal", className)}>
      {shield}
    </span>
  );
}

/**
 * The shield's outline with no mark in it (ui.md "Mark lifecycle"): dashed while nothing is checked
 * yet, a plain empty outline once removed (`.is-off` on the parent), never filled grey, never red.
 * The same slanted shape as the mark, drawn as a stroke so the dashes stay whole.
 */
export function VerifyMarkOutline() {
  return (
    <svg aria-hidden="true" className="vf-none" viewBox="0 0 26 26">
      <polygon points="6,1.5 24.5,1.5 22,14.4 11,24.5 3.2,14.4" />
    </svg>
  );
}

/** A mark with its name beside it (a mark is never shown alone). */
export function MarkName({
  kind,
  name,
  size = 18,
  className,
}: {
  kind: VerifyMarkDrawing;
  name: string;
  size?: number;
  className?: string;
}) {
  return (
    <span className={cn("vf-mn", className)}>
      <VerifyMark kind={kind} size={size} />
      <span>{name}</span>
    </span>
  );
}
