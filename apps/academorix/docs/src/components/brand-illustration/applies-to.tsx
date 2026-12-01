import type { ReactNode } from "react";

import { CHROME, joinSurfaces, joinWords } from "@/src/functions/chrome-copy";
import { COPY, type HelpRole } from "@/src/constants/copy.constant";
import type { Surface } from "@/src/functions/frontmatter";
import type { Lang } from "@/src/functions/i18n.function";
import type { PageFacts } from "@/src/functions/page-facts";

import { StatusBadge } from "./status-badge";

/** What the page's frontmatter says, read through the code (app/[lang]/[[...slug]]/page.tsx). */
export interface AppliesToFacts {
  surfaces: readonly Surface[];
  facts: PageFacts | null;
}

function Cell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="help-strip-cell">
      <span className="help-strip-key">{label}</span>
      <span className="help-strip-value">{children}</span>
    </div>
  );
}

/**
 * The Applies-to strip (MDX `<AppliesTo>`, grown from `<WhoFor>`; Help canvas v3 "custom 1"): who
 * the page is for, which app, what it needs and its status, in one surface with hairlines between.
 * Only the roles are written on the page; the app comes from `appliesTo`, "Needs" is the iam
 * catalogue's label for `permission` (English only, so it reads left to right in Arabic) and the
 * status comes from flags.ts. A cell with nothing to say is left out.
 */
export function AppliesTo({
  lang,
  roles,
  page,
}: {
  lang: Lang;
  roles?: readonly HelpRole[];
  page?: AppliesToFacts;
}) {
  const words = CHROME[lang].appliesTo;
  const names = COPY[lang].parts.roles;
  const surfaces = page?.surfaces ?? [];
  const needs = page?.facts?.needs ?? null;
  const status = page?.facts?.status?.kind;
  return (
    <div aria-label={words.label} className="help-strip not-prose" role="group">
      {roles && roles.length > 0 ? (
        <Cell label={words.whoFor}>
          {joinWords(
            roles.map((r) => names[r]),
            lang,
          )}
        </Cell>
      ) : null}
      {surfaces.length > 0 ? (
        <Cell label={words.whichApp}>
          {joinSurfaces(
            surfaces.map((s) => words.surfaces[s]),
            lang,
          )}
        </Cell>
      ) : null}
      {needs ? (
        <Cell label={words.needs}>
          <span dir="ltr" lang={needs.labelLang}>
            {needs.label}
          </span>
          <code className="help-key">{needs.key}</code>
        </Cell>
      ) : null}
      {status ? (
        <Cell label={words.status}>
          <StatusBadge kind={status} lang={lang} />
        </Cell>
      ) : null}
    </div>
  );
}
