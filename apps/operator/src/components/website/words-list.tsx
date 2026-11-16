import { Pencil, TriangleExclamation } from "@gravity-ui/icons";
import { DataGrid, type DataGridColumn } from "@heroui-pro/react/data-grid";
import { Button, Chip } from "@heroui/react";

import { useI18n } from "@/lib/i18n";
import { isChanged, type WordRow } from "@/lib/words-view";

/*
 * The phrase list of Ops → Website → Words: phrase and key, where it is used, how many academies
 * override it. One row is selected (it opens in the editor), twelve to a page. A phrase that
 * differs from live carries "Edited"; one with a language still empty carries "No <language>":
 * icon and word, never colour alone.
 */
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
  const columns: DataGridColumn<WordRow>[] = [
    {
      id: "phrase",
      header: t("ops.words.col.phrase"),
      isRowHeader: true,
      cell: (r) => {
        const missing = r.missing;
        return (
          <div
            className={`-mx-3 -my-2 min-w-0 px-3 py-2 ${
              r.key === selectedKey ? "border-s-4 border-accent ps-2" : ""
            }`}
          >
            <p className="truncate text-sm font-semibold" dir="auto">
              {r.text.en || r.key}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="truncate text-xs text-muted" dir="ltr">
                {r.key}
              </code>
              {isChanged(r) ? (
                <Chip size="sm" variant="soft">
                  <Pencil aria-hidden className="size-3" />
                  <Chip.Label>{t("ops.words.edited")}</Chip.Label>
                </Chip>
              ) : null}
              {missing.length > 0 ? (
                <Chip color="warning" size="sm" variant="soft">
                  <TriangleExclamation aria-hidden className="size-3" />
                  <Chip.Label>
                    {missing.length === 1
                      ? t("ops.words.noLanguage", { language: t(`ops.words.lang.${missing[0]!}`) })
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
          <Chip size="sm" variant="secondary">
            <Chip.Label>
              {r.usedIn[0]
                ? t.dynamic(`ops.words.place.${r.usedIn[0]}`, r.usedIn[0])
                : t(`ops.words.group.${r.group}.one`)}
            </Chip.Label>
          </Chip>
          {r.usedIn.length > 1 ? (
            <Chip size="sm" variant="secondary">
              <Chip.Label>{`+${format.number(r.usedIn.length - 1)}`}</Chip.Label>
            </Chip>
          ) : null}
        </div>
      ),
    },
    {
      id: "overrides",
      header: t("ops.words.col.override"),
      width: 80,
      align: "end",
      cell: (r) => <span className="tabular-nums">{format.number(r.overrides)}</span>,
    },
  ];
  return (
    <DataGrid<WordRow>
      aria-label={t("ops.words.listLabel")}
      columns={columns}
      className="[&_tr[aria-selected=true]_td]:bg-accent-soft"
      contentClassName="w-full min-w-0 table-fixed"
      data={[...rows]}
      footer={
        <>
          <p className="text-xs text-muted" role="status">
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
      variant="secondary"
      onSelectionChange={(keys) => {
        const next = keys === "all" ? null : ([...keys][0] as string | undefined);
        if (next) onSelect(next);
      }}
    />
  );
}
