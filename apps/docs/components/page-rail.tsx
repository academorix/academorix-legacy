import type { ReactNode } from "react";

import { CHROME, fill, formatDay } from "@/lib/chrome-copy";
import type { Lang } from "@/lib/i18n";

import { LineIcon } from "./line-icons";

/**
 * The rail under "On this page" (Fumadocs `tableOfContent.footer`; Help canvas v3 `.hp-meta`): the
 * day the page last changed, then the page's feedback slot. The feedback widget itself (no cookie,
 * no stored id, no personal data) arrives with its store in ACA-2690 and mounts as `feedback`.
 */
export function PageRail({
  lang,
  updated,
  feedback,
}: {
  lang: Lang;
  updated: string;
  feedback?: ReactNode;
}) {
  return (
    <div className="help-rail">
      <p className="help-meta">
        <LineIcon name="clock" size={14} strokeWidth={2.3} />
        <time dateTime={updated}>
          {fill(CHROME[lang].rail.updated, { date: formatDay(updated, lang) })}
        </time>
      </p>
      {feedback ?? null}
    </div>
  );
}
