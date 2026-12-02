import type { OversightSession } from "@academorix/oversight-api";
import { createPortal } from "react-dom";

import { OrgTile } from "@/components/kit/kit";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The print page of a list or figure screen (Export > "Print or save as PDF"): the very table the
 * CSV is made from, on A4, with the authority and the as-of line at the head, no app chrome, rows
 * that never split across pages and a header row that repeats on each page. It is a copy made for
 * paper (`.print-only` in styles.css: hidden on screen, the only thing that prints), put straight
 * under the body so the print stylesheet can hide the app. The caller records the export first.
 * It names no child: the table is what the screen shows, cut and banded as the screen shows it.
 */

export interface PrintTable {
  head: readonly string[];
  rows: readonly (readonly string[])[];
}

/** From this many columns the page turns to A4 landscape, so words are not broken across lines. */
const WIDE_FROM = 6;

export function PrintSheet({
  session,
  title,
  table,
}: {
  session: OversightSession;
  /** The report's own title, as the exports log names it. */
  title: string;
  table: PrintTable;
}) {
  const { t, text, dir, locale } = useI18n();
  const { n, date, time } = useFmt();
  return createPortal(
    <div className="print-only" dir={dir} lang={locale}>
      <article
        className={table.head.length > WIDE_FROM ? "print-sheet print-sheet--wide" : "print-sheet"}
      >
        <header className="print-sheet__head">
          <OrgTile initials={session.authority.brand.markInitials} tone="brand" />
          <div>
            <p className="print-sheet__authority">{text(session.authority.name)}</p>
            <h1 className="print-sheet__title">{title}</h1>
            <p className="print-sheet__asof">
              {t("oversight.minister.issued", { date: date(session.now), time: time(session.now) })}
            </p>
          </div>
        </header>
        <table className="print-sheet__table">
          <caption className="sr-only">{title}</caption>
          <thead>
            <tr>
              {table.head.map((h, i) => (
                <th key={i} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, r) => (
              <tr key={r}>
                {row.map((c, i) => (
                  <td key={i}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <footer className="print-sheet__foot">
          {t("oversight.minister.foot", { floor: n(session.profile.minCount) })}
        </footer>
      </article>
    </div>,
    document.body,
  );
}
