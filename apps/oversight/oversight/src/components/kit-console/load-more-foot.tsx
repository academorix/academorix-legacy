import { Button } from "@heroui/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Picker } from "@/components/picker/picker";
import { shouldAutoLoad } from "@/functions/cursor-list.function";
import { useFmt } from "@/functions/format.function";
import { useT } from "@/components/i18n/i18n";

import { PAGE_SIZES, type PageSize } from "./table-memory";
import type { CursorPaging } from "./use-cursor-list";

/*
 * The foot of a list read a cursor page at a time: the server's count ("20 of 1,240"), a "Load
 * more" button (the way on for the keyboard and the screen reader), the next page asked for by
 * itself when the foot scrolls into view (a few pages; then the button is the only way, a long
 * list is the person's call), the failure of a following page with "Try again" while the rows
 * stay, and a line at the end of the list. Counts are the server's `total`, never counted here.
 */
/** "20 per page": how many rows a page of the list has (remembered per table). */
export function PageSizePicker({ paging }: { paging: CursorPaging }) {
  const t = useT();
  const { n } = useFmt();
  return (
    <Picker
      chip="value"
      className="w-44"
      label={t("oversight.kit.table.rowsPerPage")}
      options={PAGE_SIZES.map((size) => ({
        id: String(size),
        label: t("oversight.kit.table.perPage", { count: n(size) }),
      }))}
      value={String(paging.pageSize)}
      onChange={(id) => id && paging.setPageSize(Number(id) as PageSize)}
    />
  );
}

export function LoadMoreFoot({
  paging,
  summary,
  extra,
  bare = false,
  loadLabel,
  showStale = true,
}: {
  paging: CursorPaging;
  /** Inside a block of its own: no rule above and no padding of a card's foot. */
  bare?: boolean;
  /** The button's words in place of "Load more" ("Older entries"). */
  loadLabel?: string;
  /** Say when a refresh failed and the rows are older than the server's answer (a table says it itself). */
  showStale?: boolean;
  /** The line in place of "Showing N of M". */
  summary?: ReactNode;
  /** Controls beside the count (the page size). */
  extra?: ReactNode;
}) {
  const t = useT();
  const { n, time } = useFmt();
  const sentinel = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(false);
  const { foot, loaded, pages, total, loadMore } = paging;

  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const watch = new IntersectionObserver(([entry]) => setInView(Boolean(entry?.isIntersecting)), {
      rootMargin: "0px 0px 240px 0px",
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  useEffect(() => {
    if (shouldAutoLoad({ foot, inView, pages })) loadMore();
  }, [foot, inView, pages, loadMore]);

  const count =
    summary ??
    t("oversight.kit.table.showing", {
      shown: n(loaded),
      total: n(total ?? loaded),
    });

  return (
    <>
      {showStale && paging.refreshFailed ? (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm text-danger" role="alert">
          {paging.updatedAt
            ? t("oversight.kit.table.staleSince", {
                time: time(new Date(paging.updatedAt).toISOString()),
              })
            : t("oversight.kit.table.staleData")}
          <Button size="sm" variant="secondary" onPress={paging.refresh}>
            {t("oversight.state.error.retry")}
          </Button>
        </div>
      ) : null}
      <div
        className={
          bare
            ? "flex flex-wrap items-center justify-between gap-3"
            : "flex flex-wrap items-center justify-between gap-3 border-t border-separator px-4 py-3"
        }
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <p aria-live="polite" className="text-sm text-muted tabular-nums" role="status">
            {count}
            {foot === "end" && pages > 1 ? ` ${t("oversight.kit.table.endOfList")}` : null}
          </p>
          {extra}
        </div>
        <div ref={sentinel} className="flex flex-wrap items-center justify-end gap-2">
          {foot === "error" ? (
            <>
              <p className="text-sm text-danger" role="alert">
                {t("oversight.kit.table.moreFailed")}
              </p>
              <Button size="sm" variant="secondary" onPress={paging.retryMore}>
                {t("oversight.state.error.retry")}
              </Button>
            </>
          ) : foot === "more" || foot === "loading" ? (
            <Button isPending={foot === "loading"} size="sm" variant="secondary" onPress={loadMore}>
              {loadLabel ?? t("oversight.kit.table.loadMore")}
            </Button>
          ) : null}
        </div>
      </div>
    </>
  );
}
