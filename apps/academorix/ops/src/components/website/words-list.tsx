import { Pencil, TriangleExclamation } from "@gravity-ui/icons";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Chip } from "@heroui/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

import { useI18n } from "@/components/i18n/i18n";

import { Tag } from "./controls";
import type { WordLocale } from "@/functions/words-text.function";
import { isChanged, type WordGroup, type WordRow } from "@/functions/words-view.function";

type I18n = Pick<ReturnType<typeof useI18n>, "t" | "format">;

/*
 * The phrase list of Ops → Website → Words: phrase and key, where it is used, how many academies
 * override it. One row is selected (it opens in the editor), twelve to a page. A phrase that
 * differs from live carries "Edited"; one with a language still empty carries "No <language>":
 * icon and word, never colour alone.
 */
/*
 * The board's table: uppercase muted headings, no fill under them, and the open row as one strip
 * (the whole row on the second surface with a 3 px lime mark at its start edge, mirrored in Arabic).
 */
export const LIST_CLASS =
  "rounded-surface border border-separator bg-surface p-0 [&_td]:px-3 [&_td]:py-1.5 [&_th]:px-3 [&_th]:py-2 [&_th]:after:content-none [&_td]:rounded-none  [&_th]:type-caption [&_th]:font-semibold [&_th]:uppercase [&_th]:tracking-wider [&_th]:text-muted rtl:[&_th]:tracking-normal " +
  "[&_tr[aria-selected=true]_td]:bg-surface-secondary [&_tr[aria-selected=true]_td:first-child]:relative " +
  "[&_tr[aria-selected=true]_td:first-child]:before:absolute [&_tr[aria-selected=true]_td:first-child]:before:inset-y-0 " +
  "[&_tr[aria-selected=true]_td:first-child]:before:start-0 [&_tr[aria-selected=true]_td:first-child]:before:w-[3px] " +
  "[&_tr[aria-selected=true]_td:first-child]:before:bg-mark [&_tr[aria-selected=true]_td:first-child]:before:content-['']";

/** A phrase group's name for one phrase (a closed set, so every group has its catalogue key). */
const GROUP_KEY: Record<WordGroup, AcademorixMessageKey> = {
  button: "ops.words.group.button.one",
  eyebrow: "ops.words.group.eyebrow.one",
  sticky: "ops.words.group.sticky.one",
  form: "ops.words.group.form.one",
  email: "ops.words.group.email.one",
  other: "ops.words.group.other.one",
};

/** A language's name (a closed set, so every language has its catalogue key). */
const LANGUAGE_KEY: Record<WordLocale, AcademorixMessageKey> = {
  en: "ops.words.lang.en",
  ar: "ops.words.lang.ar",
  ru: "ops.words.lang.ru",
  hi: "ops.words.lang.hi",
  ur: "ops.words.lang.ur",
  bn: "ops.words.lang.bn",
  ml: "ops.words.lang.ml",
  fil: "ops.words.lang.fil",
  fa: "ops.words.lang.fa",
  "zh-Hans": "ops.words.lang.zh-Hans",
  fr: "ops.words.lang.fr",
  es: "ops.words.lang.es",
  "pt-BR": "ops.words.lang.pt-BR",
  de: "ops.words.lang.de",
  tr: "ops.words.lang.tr",
};

/** The list's columns. Built at module scope: the cell renderers are not components of the list. */
function wordColumns({ t, format }: I18n): DataGridColumn<WordRow>[] {
  return [
    {
      id: "phrase",
      header: t("ops.words.col.phrase"),
      isRowHeader: true,
      cell: (r) => {
        const missing = r.missing;
        return (
          <div className="min-w-0" dir="ltr">
            <p className="truncate type-small font-semibold">{r.text.en || r.key}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <code className="truncate font-mono! type-caption text-muted">{r.key}</code>
              {isChanged(r) ? (
                <Tag tone="accent">
                  <Pencil aria-hidden />
                  {t("ops.words.edited")}
                </Tag>
              ) : null}
              {missing.length > 0 ? (
                <Chip color="warning" size="sm" variant="soft">
                  <TriangleExclamation aria-hidden className="size-3" />
                  <Chip.Label>
                    {missing.length === 1
                      ? t("ops.words.noLanguage", { language: t(LANGUAGE_KEY[missing[0]!]) })
                      : t("ops.words.noLanguages", { count: missing.length })}
                  </Chip.Label>
                </Chip>
              ) : null}
            </div>
          </div>
        );
      },
    },
    {
      id: "usedIn",
      header: t("ops.words.col.usedIn"),
      width: 130,
      cell: (r) => (
        <div className="flex items-center gap-1">
          <Tag>
            {r.usedIn[0]
              ? t.dynamic(`ops.words.place.${r.usedIn[0]}`, r.usedIn[0])
              : t(GROUP_KEY[r.group])}
          </Tag>
          {r.usedIn.length > 1 ? (
            <Tag>
              <bdi dir="ltr">{`+${format.number(r.usedIn.length - 1)}`}</bdi>
            </Tag>
          ) : null}
        </div>
      ),
    },
    {
      id: "overrides",
      header: t("ops.words.col.override"),
      width: 76,
      align: "end",
      cell: (r) => <span className="tabular-nums">{format.number(r.overrides)}</span>,
    },
  ];
}

export function WordsList({
  rows,
  total,
  selectedKey,
  from,
  to,
  page,
  pages,
  onSelect,
  onPage,
}: {
  rows: readonly WordRow[];
  total: number;
  selectedKey: string | null;
  from: number;
  to: number;
  page: number;
  pages: number;
  onSelect: (key: string) => void;
  onPage: (page: number) => void;
}) {
  const { t, format } = useI18n();
  const columns = wordColumns({ t, format });
  return (
    <DataGrid<WordRow>
      aria-label={t("ops.words.listLabel")}
      columns={columns}
      className={`${LIST_CLASS} [&_th:nth-child(2)]:w-[130px] [&_th:nth-child(3)]:w-[76px]`}
      contentClassName="w-full min-w-0 table-fixed"
      data={[...rows]}
      footer={
        <>
          <p className="type-caption text-muted" role="status">
            {t("ops.words.range", {
              from: format.number(from),
              to: format.number(to),
              total: format.number(total),
            })}
          </p>
          <div className="flex gap-2">
            <Button
              isDisabled={page <= 1}
              size="sm"
              variant="secondary"
              onPress={() => onPage(page - 1)}
            >
              {t("ops.words.previous")}
            </Button>
            <Button
              isDisabled={page >= pages}
              size="sm"
              variant="secondary"
              onPress={() => onPage(page + 1)}
            >
              {t("ops.words.next")}
            </Button>
          </div>
        </>
      }
      footerClassName="justify-between gap-3 p-3"
      getRowId={(r) => r.key}
      selectedKeys={selectedKey ? new Set([selectedKey]) : new Set<string>()}
      selectionBehavior="replace"
      selectionMode="single"
      variant="primary"
      onSelectionChange={(keys) => {
        const next = keys === "all" ? null : ([...keys][0] as string | undefined);
        if (next) onSelect(next);
      }}
    />
  );
}
