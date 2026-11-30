/**
 * Reveal: a one-time entrance for any block (ui.md 5g.11 "Kit", ACA-2385). Server component: it only
 * writes `data-ld-enter`, which the page's one motion runtime (./motion-client → ./enter-client)
 * plays once when the block meets the in-view rule (./in-view: 25 % of it or 200 px), up 18 px and
 * in on --ease-burst (src/styles/land/enter.css). The HTML is the settled block, so with no script,
 * before it runs, and under reduced motion it simply shows.
 *
 * A row of revealed cards cascades when each gets its place (`index`), 55 ms apart.
 *
 *   <Reveal as="article" index={i}>…</Reveal>
 */
import type { CSSProperties, ElementType, HTMLAttributes, ReactNode } from "react";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

export function Reveal({
  as: Tag = "div",
  index,
  kind = "card",
  style,
  children,
  ...rest
}: Omit<HTMLAttributes<HTMLElement>, "style"> & {
  as?: ElementType;
  /** Its place in a row of revealed blocks (cascades 55 ms apart). */
  index?: number;
  /** `card` (up 18 px) or `frame` (a product frame, up 26 px). */
  kind?: "card" | "frame";
  style?: CSSProperties;
  children?: ReactNode;
}) {
  return (
    <Tag
      {...rest}
      data-ld-enter={kind}
      style={index === undefined ? style : ({ ...style, "--ld-i": index } as Vars)}
    >
      {children}
    </Tag>
  );
}
