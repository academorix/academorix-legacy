import { cn } from "@heroui/styles";
import type { CSSProperties, ReactNode } from "react";

type Level = "h1" | "h2" | "h3";

/**
 * Brand display type — Barlow Condensed 900 italic, uppercase. `xl` is display-xl (energy 4,
 * one per page: the hero); `md` is display; `title` is the 28px title step. Sizes clamp
 * down so a 360px screen never scrolls sideways; line-height and tracking stay the brand's.
 */
const SIZE: Record<"xl" | "md" | "title", { cls: string; style: CSSProperties }> = {
  xl: { cls: "type-display-xl", style: { fontSize: "clamp(3.25rem, 10.5vw, 6rem)" } },
  md: { cls: "type-display", style: { fontSize: "clamp(2.25rem, 6.5vw, 3.5rem)" } },
  title: { cls: "type-title", style: {} },
};

export function Display({
  as: Tag = "h2",
  size = "md",
  className,
  children,
  id,
}: {
  as?: Level;
  size?: "xl" | "md" | "title";
  className?: string;
  children: ReactNode;
  id?: string;
}) {
  const s = SIZE[size];
  return (
    <Tag className={cn(s.cls, "italic text-balance", className)} id={id} style={s.style}>
      {children}
    </Tag>
  );
}

/** The 12px uppercase label used as a section eyebrow. */
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("type-label text-mark", className)}>{children}</p>;
}
