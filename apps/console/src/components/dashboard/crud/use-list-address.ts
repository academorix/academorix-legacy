import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router";

import { LIST_URL_KEYS, readListUrl, writeListUrl, type ListLayout } from "./list-model";
import { readUrlState, writeUrlState } from "./url-state";

/*
 * The address of a list that is not a `ResourceTable` (Athletes, paged by the server): the same
 * keys as the table (`?q=`, `?f.<filter>=`, `?view=`, `?layout=`, `?group=`), so a link opens
 * the list as it was left and Back undoes a filter. Typing in search replaces the entry; every
 * other change is a new one. A route drawer over the list (another path) leaves the address
 * alone, and closing it puts the list's keys back. The list reads its first state from
 * `readListAddress` in its own initial state, so nothing flashes.
 */

export interface ListAddress {
  search: string;
  /** Filter id → option id. */
  filters: Record<string, string>;
  /** Absent = the first tab. */
  view?: string;
  layout: ListLayout;
  group?: string;
}

const same = (a: ListAddress, b: ListAddress) =>
  a.search === b.search &&
  a.view === b.view &&
  a.layout === b.layout &&
  a.group === b.group &&
  JSON.stringify(a.filters) === JSON.stringify(b.filters);

export function parseListAddress(
  params: URLSearchParams,
  filterIds: readonly string[],
  /** The layout when the address names none: the person's saved one (R1-34), else Table. */
  fallbackLayout: ListLayout = "table",
): ListAddress {
  const u = readUrlState(params, filterIds);
  const x = readListUrl(params);
  return {
    search: u.search,
    filters: u.filters,
    view: x.view,
    layout: x.layout ?? fallbackLayout,
    group: x.group,
  };
}

/** The list's first state, read from the address as it is now. */
export function readListAddress(
  filterIds: readonly string[],
  fallbackLayout: ListLayout = "table",
): ListAddress {
  const search = typeof window === "undefined" ? "" : window.location.search;
  return parseListAddress(new URLSearchParams(search), filterIds, fallbackLayout);
}

export function useListAddress({
  enabled,
  filterIds,
  value,
  onChange,
  fallbackLayout = "table",
}: {
  enabled: boolean;
  /** Layout for an address that names none (the person's saved one). */
  fallbackLayout?: ListLayout;
  filterIds: readonly string[];
  value: ListAddress;
  /** The address changed under the list (Back, Forward, a link): put this on screen. */
  onChange: (next: ListAddress) => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const home = useRef<string | null>(null);
  const lastPath = useRef<string | null>(null);
  const written = useRef<string | null>(null);
  const restoring = useRef(false);
  const latest = useRef({ value, onChange, fallbackLayout });
  useEffect(() => {
    latest.current = { value, onChange, fallbackLayout };
  });
  const ids = filterIds.join("|");

  // Address → list (the first run only records where home is).
  useEffect(() => {
    if (!enabled) return;
    const search = location.search.replace(/^\?/, "");
    const came = lastPath.current !== null && lastPath.current !== location.pathname;
    lastPath.current = location.pathname;
    if (home.current === null) {
      home.current = location.pathname;
      written.current = search;
      return;
    }
    if (location.pathname !== home.current) return;
    const params = new URLSearchParams(search);
    const ours = [...params.keys()].some(
      (k) => k === "q" || k.startsWith("f.") || (LIST_URL_KEYS as readonly string[]).includes(k),
    );
    if (came && !ours) {
      restoring.current = true; // a drawer closed with navigate(".."): write the list back
      return;
    }
    if (search === written.current) return;
    written.current = search;
    latest.current.onChange(parseListAddress(params, filterIds, latest.current.fallbackLayout));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ids stands for filterIds
  }, [enabled, location.pathname, location.search, ids]);

  // List → address.
  const sig = JSON.stringify(value);
  useEffect(() => {
    if (!enabled || home.current === null || home.current !== location.pathname) return;
    const cur = new URLSearchParams(location.search);
    const next = writeListUrl(
      writeUrlState(cur, { search: value.search, filters: value.filters, page: 1 }),
      { view: value.view, layout: value.layout, group: value.group },
    ).toString();
    const replace = restoring.current;
    restoring.current = false;
    if (next === cur.toString()) return;
    const now = parseListAddress(cur, filterIds, latest.current.fallbackLayout);
    const onlyText = same({ ...now, search: value.search }, value);
    written.current = next;
    void navigate(
      { pathname: location.pathname, search: next ? `?${next}` : "", hash: location.hash },
      { replace: replace || onlyText, preventScrollReset: true, state: location.state },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sig stands for value
  }, [enabled, location.pathname, sig]);
}
