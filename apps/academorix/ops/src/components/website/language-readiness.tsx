import { Check, TriangleExclamation, Xmark } from "@gravity-ui/icons";
import { Button, Popover } from "@heroui/react";

import { useI18n } from "@/components/i18n/i18n";
import { listJoin } from "@/functions/list-join.function";
import { WORD_LOCALES, type WordLocale } from "@/functions/words-text.function";

import { Tag } from "./controls";
import { useLanguageName } from "./words-languages";

/*
 * "Languages ready" for a template or a policy, for all fifteen: the count, one chip per language
 * (icon and code, with its percentage while it is not complete: never colour alone), and "What is
 * missing" with the list of items each unfinished language still lacks. English, Arabic and Russian
 * must be complete to publish; the other twelve are optional and fall back to the default language.
 */

/** The short code a chip carries: two or three letters, upper case (`zh-Hans` is ZH, `pt-BR` is PT). */
export const shortCode = (l: WordLocale): string => l.split("-")[0]!.toUpperCase();

export function LanguageChips({
  ready,
  gaps,
  gapName,
}: {
  /** 0 to 100 per language. */
  ready: Readonly<Record<WordLocale, number>>;
  /** What each language lacks, by name. */
  gaps: Readonly<Record<WordLocale, readonly string[]>>;
  /** The words for a gap's name (a template word, a policy section). */
  gapName: (gap: string) => string;
}) {
  const { t, format, locale } = useI18n();
  const name = useLanguageName();
  const done = WORD_LOCALES.filter((l) => ready[l] >= 100);
  const open = WORD_LOCALES.filter((l) => ready[l] < 100);
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-2">
        <p className="type-caption font-semibold">
          {t("ops.templates.readyCount", {
            ready: format.number(done.length),
            total: format.number(WORD_LOCALES.length),
          })}
        </p>
        {open.length > 0 ? (
          <Popover>
            <Button className="h-6 min-h-0 px-1.5 type-caption" size="sm" variant="ghost">
              {t("ops.templates.whatIsMissing")}
            </Button>
            <Popover.Content className="w-96 max-w-[calc(100vw-2rem)] p-0" placement="bottom start">
              <Popover.Dialog
                aria-label={t("ops.templates.whatIsMissing")}
                className="max-h-96 overflow-y-auto p-3 outline-none"
              >
                <Popover.Heading className="mb-2 type-small font-semibold">
                  {t("ops.templates.whatIsMissing")}
                </Popover.Heading>
                <ul className="flex flex-col gap-1">
                  {open.map((l) => {
                    const lacking = gaps[l] ?? [];
                    const names = lacking.slice(0, 6).map(gapName);
                    return (
                      <li
                        key={l}
                        className="rounded-control bg-surface-secondary px-2.5 py-2 type-caption"
                      >
                        <p className="font-semibold">
                          {name(l)}{" "}
                          <span className="font-normal tabular-nums text-muted">{`${format.number(ready[l])}%`}</span>
                        </p>
                        <p className="text-muted">
                          {listJoin(names, locale)}
                          {lacking.length > names.length
                            ? ` ${t("ops.templates.andMore", { count: lacking.length - names.length })}`
                            : ""}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </Popover.Dialog>
            </Popover.Content>
          </Popover>
        ) : null}
      </div>
      <ul aria-label={t("ops.templates.languages")} className="flex flex-wrap gap-1">
        {WORD_LOCALES.map((l) => {
          const pct = ready[l];
          return (
            <li key={l}>
              <Tag tone={pct >= 100 ? "plain" : pct > 0 ? "warning" : "danger"}>
                {pct >= 100 ? (
                  <Check aria-hidden />
                ) : pct > 0 ? (
                  <TriangleExclamation aria-hidden />
                ) : (
                  <Xmark aria-hidden />
                )}
                <span aria-hidden dir="ltr">
                  {pct >= 100 ? shortCode(l) : `${shortCode(l)} ${format.number(pct)}%`}
                </span>
                <span className="sr-only">
                  {pct >= 100 ? name(l) : `${name(l)} ${format.number(pct)}%`}
                </span>
              </Tag>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
