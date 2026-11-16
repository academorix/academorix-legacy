import type { SiteDocumentV2, SiteLocale } from "@academorix/domain";
import { ChevronDown, ChevronUp, CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useId, useState } from "react";

import { StatusChip } from "@/components/platform";
import { useI18n, useT } from "@/lib/i18n";

import { BetaTag, useLanguageName } from "./language-switch";
import { languageInfo } from "./languages.ts";
import { languageReadiness, missingByPlace, type LanguageReadiness } from "./publish-model";
import { usePlaceName } from "./publish-words";

/*
 * Publish, "Languages" (no board draws it yet; the rows follow the Settings board's language rows):
 * for every language the site offers besides the default, whether its pages are ready. A language
 * with texts missing is a note, not a block: visitors reading it see the default language for what
 * is not written, never an empty page, and the missing texts are listed by page and section one
 * press away. A Beta language also says once that no native reader has read the words yet.
 */

/**
 * The fields missing in one place, each named once with how many ("button or link words (4)"):
 * a header with five links would otherwise say the same words five times.
 */
export function missingFieldsLine(
  fields: readonly string[],
  word: (field: string) => string,
  locale?: string,
) {
  const counts = new Map<string, number>();
  for (const f of fields) counts.set(f, (counts.get(f) ?? 0) + 1);
  const items = [...counts].map(([f, n]) => (n > 1 ? `${word(f)} (${n})` : word(f)));
  // The list's own separator: Arabic writes its comma, not a Latin one.
  return locale
    ? new Intl.ListFormat(locale, { style: "narrow", type: "unit" }).format(items)
    : items.join(", ");
}

export function PublishLanguages({
  doc,
  published,
  lang,
}: {
  doc: SiteDocumentV2;
  published: SiteDocumentV2 | null;
  lang: SiteLocale;
}) {
  const t = useT();
  const name = useLanguageName();
  const rows = languageReadiness(doc);
  if (!rows.length) return null;
  const beta = rows.some((r) => languageInfo(r.locale).beta);
  return (
    <section aria-labelledby="publish-languages" className="grid gap-2">
      <h3 className="type-small font-semibold!" id="publish-languages">
        {t("console.website.publish.languages.title")}
      </h3>
      <ul className="grid gap-1 rounded-lg border border-separator bg-surface p-1.5">
        {rows.map((r) => (
          <LanguageRow key={r.locale} doc={doc} lang={lang} published={published} row={r} />
        ))}
      </ul>
      <p className="type-caption text-muted">
        {t("console.website.publish.languages.fallback", { fallback: name(doc.defaultLocale) })}
        {beta ? ` ${t("console.website.publish.languages.betaNote")}` : ""}
      </p>
    </section>
  );
}

function LanguageRow({
  doc,
  published,
  lang,
  row,
}: {
  doc: SiteDocumentV2;
  published: SiteDocumentV2 | null;
  lang: SiteLocale;
  row: LanguageReadiness;
}) {
  const t = useT();
  const id = useId();
  const [open, setOpen] = useState(false);
  const name = useLanguageName();
  const placeName = usePlaceName(doc, published, lang);
  const { locale: uiLocale } = useI18n();
  const info = languageInfo(row.locale);
  return (
    <li className="grid gap-1.5 rounded-md px-2.5 py-2">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <b className="type-small" dir={info.dir} lang={info.code}>
            {info.native}
          </b>
          <span className="type-caption text-muted">{name(row.locale)}</span>
          <BetaTag code={row.locale} />
        </span>
        {row.ready ? (
          <StatusChip
            icon={CircleCheck}
            label={t("console.website.publish.languages.ready")}
            tone="success"
          />
        ) : (
          <Button
            aria-controls={id}
            aria-expanded={open}
            size="sm"
            variant="ghost"
            onPress={() => setOpen((v) => !v)}
          >
            {open
              ? t("console.website.publish.untranslated.hide")
              : t("console.website.publish.untranslated.show")}
            {open ? <ChevronUp aria-hidden /> : <ChevronDown aria-hidden />}
          </Button>
        )}
      </div>
      {row.ready ? null : (
        <span className="flex">
          <StatusChip
            icon={TriangleExclamation}
            label={t("console.website.publish.languages.missing", {
              count: row.missing.length,
              fallback: name(doc.defaultLocale),
            })}
            tone="warning"
          />
        </span>
      )}
      {open && !row.ready ? (
        <ul className="grid gap-1 ps-1" id={id}>
          {missingByPlace(row.missing).map((g, i) => (
            <li key={i} className="type-small">
              <span className="font-semibold">{placeName(g.place)}</span>
              {": "}
              {missingFieldsLine(
                g.fields,
                (f) => t.dynamic(`console.website.publish.field.${f}`, f),
                uiLocale,
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}
