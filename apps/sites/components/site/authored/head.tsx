import type { SiteText } from "@academorix/domain";
import type { ReactNode } from "react";

import { t, type SiteCtx } from "../ctx";
import { W } from "./words";

/*
 * The head of an authored section (= kit `SecHead`, with the academy's words marked when they fall
 * back to another language): title and lead; `end` puts an action at the end of the same row. The
 * page's first section names the page (`h1`), every other one is an `h2`.
 */
export function Head({
  ctx,
  title,
  intro,
  first,
  end,
  children,
}: {
  ctx: SiteCtx;
  title?: SiteText | null;
  intro?: SiteText | null;
  first?: boolean;
  end?: ReactNode;
  /** More in the head's column, under the lead (a link). */
  children?: ReactNode;
}) {
  const h = t(ctx, title);
  const p = t(ctx, intro);
  if (!h && !p && !children) return end ? <div className="st-sec-hr">{end}</div> : null;
  const H = first ? "h1" : "h2";
  const head = (
    <div className="st-sec-h">
      {h ? (
        <H className="st-h2">
          <W ctx={ctx} v={title} />
        </H>
      ) : null}
      {p ? (
        <p className="st-lead st-muted">
          <W ctx={ctx} v={intro} />
        </p>
      ) : null}
      {children}
    </div>
  );
  return end ? (
    <div className="st-sec-hr">
      {head}
      {end}
    </div>
  ) : (
    head
  );
}

/** The kit's grid columns for a number of cards: four in a row, two, else three. */
export const gridCols = (n: number) => (n === 4 || n >= 7 ? "st-c4" : n <= 2 ? "st-c2" : "st-c3");
