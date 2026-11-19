import type {
  SiteHeroBackground,
  SiteHeroLayout,
  SiteImageSide,
  SiteTone,
} from "@academorix/domain";
import { clsx } from "clsx";
import type { ReactNode } from "react";

/*
 * The small pictures of the editor's picture choices (canvas EditorMain "Background" and
 * "Layout"; ui.md "Choosing how something looks"): a mini page drawn from the theme tokens, the
 * accent for the part that changes, only what differs between the options. Decorative: the card's
 * radio and name carry the choice. Blocks only (no drawing), so they follow the academy's accent,
 * both themes and right to left.
 */

function Mini({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <span
      className={clsx(
        "flex aspect-[5/3] w-full flex-col justify-center gap-1 overflow-hidden p-2",
        className?.includes("bg-") ? undefined : "bg-surface",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A line of text in the mini page: `w` is a fraction of the width. */
function Line({ w, className }: { w: string; className?: string }) {
  return (
    <span
      className={clsx("block h-1 shrink-0", className ?? "bg-foreground/40")}
      style={{ width: w }}
    />
  );
}

/** The heading block. */
function Head({ w, className }: { w: string; className?: string }) {
  return (
    <span
      className={clsx("block h-1.5 shrink-0", className ?? "bg-foreground/70")}
      style={{ width: w }}
    />
  );
}

/** A button. */
function Key({ className }: { className?: string }) {
  return <span className={clsx("block h-1.5 w-1/3 shrink-0", className ?? "bg-accent")} />;
}

/** A hero's background: the brand colour, slanted bars on it, a plain page, or a photo. */
export function HeroBackgroundPreview({ kind }: { kind: SiteHeroBackground }) {
  if (kind === "plain")
    return (
      <Mini>
        <Head w="62%" />
        <Line w="44%" />
        <Key />
      </Mini>
    );
  if (kind === "photo")
    return (
      <Mini className="relative bg-foreground/60">
        {/* A landscape: a hill and a sun, the words over it. */}
        <span className="absolute inset-x-0 bottom-0 h-2/5 bg-foreground/40" />
        <span className="absolute end-3 top-2 size-2.5 rounded-control bg-surface/70" />
        <span className="relative grid gap-1">
          <Head className="bg-surface" w="58%" />
          <Line className="bg-surface/70" w="40%" />
          <Key />
        </span>
      </Mini>
    );
  return (
    <Mini className="relative bg-accent">
      {kind === "pattern" ? (
        <span aria-hidden className="absolute inset-y-0 end-2 flex items-center gap-1">
          {[0, 1, 2].map((i) => (
            <span key={i} className="block h-8 w-1.5 -skew-x-12 bg-accent-foreground/30" />
          ))}
        </span>
      ) : null}
      <span className="relative grid gap-1">
        <Head className="bg-accent-foreground" w="58%" />
        <Line className="bg-accent-foreground/60" w="40%" />
        <Key className="bg-accent-foreground" />
      </span>
    </Mini>
  );
}

/** Where a hero's words sit: at the start, centred, or beside a picture. */
export function HeroLayoutPreview({ layout }: { layout: SiteHeroLayout }) {
  if (layout === "split")
    return (
      <Mini className="grid grid-cols-2 items-center gap-2">
        <span className="grid gap-1">
          <Head w="90%" />
          <Line w="70%" />
          <Key className="w-1/2 bg-accent" />
        </span>
        <span className="block h-full min-h-8 bg-accent/30" />
      </Mini>
    );
  return (
    <Mini className={layout === "center" ? "items-center" : "items-start"}>
      <Head w="60%" />
      <Line w="44%" />
      <Key />
    </Mini>
  );
}

/** A section's colour: the page, dark, or the brand colour. */
export function TonePreview({ tone }: { tone: SiteTone }) {
  const ground = tone === "dark" ? "bg-foreground" : tone === "brand" ? "bg-accent" : "bg-surface";
  const ink =
    tone === "dark" ? "bg-surface/70" : tone === "brand" ? "bg-accent-foreground/70" : undefined;
  return (
    <Mini className={ground}>
      <Head className={ink ?? "bg-foreground/70"} w="50%" />
      <span className="grid grid-cols-3 gap-1">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className={clsx(
              "block h-4",
              tone === "plain" ? "border border-separator bg-surface-secondary" : "bg-surface/20",
            )}
          />
        ))}
      </span>
    </Mini>
  );
}

/** Which side of a text section its picture sits on (start = left in English). */
export function ImageSidePreview({ side }: { side: SiteImageSide }) {
  const picture = <span className="block h-full min-h-8 bg-accent/30" />;
  const words = (
    <span className="grid gap-1">
      <Head w="80%" />
      <Line w="100%" />
      <Line w="70%" />
    </span>
  );
  return (
    <Mini className="grid grid-cols-2 items-center gap-2">
      {side === "start" ? (
        <>
          {picture}
          {words}
        </>
      ) : (
        <>
          {words}
          {picture}
        </>
      )}
    </Mini>
  );
}
