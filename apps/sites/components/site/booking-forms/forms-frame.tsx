import type { ReactNode } from "react";

import type { SiteCtx } from "../ctx";
import { AcademyShell } from "../page";

/* The academy's shell around one form section (canvas SiteTrialBook, SiteTrialDone, SiteRegister). */
export function FormsFrame({
  ctx,
  children,
  crumbs,
}: {
  ctx: SiteCtx;
  children: ReactNode;
  crumbs?: ReactNode;
}) {
  return (
    <AcademyShell ctx={ctx} ld={[]}>
      <section className="st-sec bf" aria-label={ctx.page.title[ctx.locale] ?? undefined}>
        <div className="st-wrap">
          {crumbs}
          {children}
        </div>
      </section>
    </AcademyShell>
  );
}
