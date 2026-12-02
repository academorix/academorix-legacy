/*
 * The foot of a list read a cursor page at a time: the server's count ("20 of 1,240"), a "Load
 * more" button (the way on for the keyboard and the screen reader), the next page asked for by
 * itself when the foot scrolls into view (a few pages; then the button is the only way, a long
 * list is the person's call), the failure of a following page with "Try again" while the rows
 * stay, and a line at the end of the list. Counts are the server's `total`, never counted here.
 * Moved from apps/oversight/oversight/src/components/kit-console/load-more-foot.tsx (ACA-1292).
 */
import { Button } from "@heroui/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { shouldAutoLoad } from "./core/cursor-list";
import type { CursorPaging } from "./core/react/use-cursor-list";
import { PAGE_SIZES } from "./core/table-memory";
import { useKitParts } from "./kit-parts";
import { useKitText } from "./kit-text";

/**
 * "20 per page": how many rows a page of the list has (remembered per table).
 *
 * @param props.paging - the list's paging (`useCursorListView`)
 */
export function PageSizePicker({ paging }: { paging: CursorPaging }) {
  const text = useKitText();
  const { Picker } = useKitParts();
  return (
    <Picker
      chip="value"
      className="w-44"
      label={text.tableRowsPerPage}
      options={PAGE_SIZES.map((size) => ({ id: String(size), label: text.tablePerPage(size) }))}
      value={String(paging.pageSize)}
      onChange={(id) => {
        const size = PAGE_SIZES.find((s) => String(s) === id);
        if (size) paging.setPageSize(size);
      }}
    />
  );
}

/**
 * The foot of a cursor-paged list.
 *
 * @param props.paging - the list's paging
 * @param props.summary - the line in place of "Showing N of M"
 * @param props.extra - controls beside the count (the page size)
 * @param props.bare - inside a block of its own: no rule above and no padding of a card's foot
 * @param props.loadLabel - the button's words in place of "Load more" ("Older entries")
 * @param props.showStale - say when a refresh failed and the rows are older than the server's
 *   answer (a table says it itself)
 */
export function LoadMoreFoot({
  paging,
  summary,
  extra,
  bare = false,
  loadLabel,
  showStale = true,
}: {
  paging: CursorPaging;
  bare?: boolean;
  loadLabel?: string;
  showStale?: boolean;
  summary?: ReactNode;
  extra?: ReactNode;
}) {
  const text = useKitText();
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

  const count = summary ?? text.tableShowing(loaded, total ?? loaded);

  return (
    <>
      {showStale && paging.refreshFailed ? (
        <div className="mb-2 flex flex-wrap items-center gap-2 text-sm text-danger" role="alert">
          {paging.updatedAt ? text.tableStaleSince(paging.updatedAt) : text.tableStaleData}
          <Button size="sm" variant="secondary" onPress={paging.refresh}>
            {text.retry}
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
            {foot === "end" && pages > 1 ? ` ${text.tableEndOfList}` : null}
          </p>
          {extra}
        </div>
        <div ref={sentinel} className="flex flex-wrap items-center justify-end gap-2">
          {foot === "error" ? (
            <>
              <p className="text-sm text-danger" role="alert">
                {text.tableMoreFailed}
              </p>
              <Button size="sm" variant="secondary" onPress={paging.retryMore}>
                {text.retry}
              </Button>
            </>
          ) : foot === "more" || foot === "loading" ? (
            <Button isPending={foot === "loading"} size="sm" variant="secondary" onPress={loadMore}>
              {loadLabel ?? text.tableLoadMore}
            </Button>
          ) : null}
        </div>
      </div>
    </>
  );
}
