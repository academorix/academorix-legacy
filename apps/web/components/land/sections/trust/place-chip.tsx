/**
 * The chip of a place on the residency map and in its list: an icon and the document's word, the
 * tone from the place's kind (live region: ok; coming: the Coming chip; AI: the Academorix AI mark;
 * demo: a warning). Colour is never the only signal.
 */
import { CircleCheck, Clock, Layers, TriangleExclamation } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type { TrustPlaceKind } from "@/lib/marketing/content";

import { AiMark } from "../../brand/ai-mark";

export function PlaceChip({ kind, children }: { kind: TrustPlaceKind; children: ReactNode }) {
  return (
    <span
      className={cn(
        "ld-st",
        kind === "stored" && "ok",
        kind === "future" && "coming",
        kind === "demo" && "warn",
        kind === "ai" && "bg-surface shadow-[inset_0_0_0_1px_var(--field-border)]",
      )}
    >
      {kind === "stored" ? (
        <CircleCheck aria-hidden="true" />
      ) : kind === "future" ? (
        <Clock aria-hidden="true" />
      ) : kind === "demo" ? (
        <TriangleExclamation aria-hidden="true" />
      ) : kind === "ai" ? (
        <AiMark className="size-3 text-(--ai-ink)" />
      ) : (
        <Layers aria-hidden="true" />
      )}
      {children}
    </span>
  );
}
