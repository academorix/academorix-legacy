import type { SearchHit } from "@academorix/api";
import { MIN_SEARCH_LENGTH, useEntitySearch } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { Magnifier } from "@gravity-ui/icons";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";

import { useAssistant } from "@/components/dashboard/assistant";
import { useDebounced } from "@/components/dashboard/filters";
import { PageShell } from "@/components/dashboard/layout/page-shell";
import { useCanOpen } from "@/functions/access.function";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useT } from "@/components/i18n/i18n";

import { parseQuery } from "../command-center/query";
import { rememberRecentRecord } from "../command-center/recents";
import { EmptyState } from "../empty-state";
import { ErrorState } from "../error-state";

import { groupHits, hitHref, KIND_ORDER } from "./hit-model";
import { Highlight } from "./highlight";
import { kindIcon } from "./kind-icon";
import { useHitSubtitle } from "./use-hit-rows";

/*
 * The results page, at `/search?q=&kind=` (the "See all" of ⌘K). The address carries the words
 * typed and a kind, nothing else. Results are grouped by kind; each found record opens, or is
 * handed to the Assistant. The server answers only what this role may already see in the lists.
 */
export default function SearchResultsPage() {
  const t = useT();
  const canOpen = useCanOpen();
  const assistant = useAssistant();
  const subtitle = useHitSubtitle();
  const { me } = useConsoleSession();
  const userId = me?.user.id ?? null;
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const kind = params.get("kind");
  const parsed = useMemo(() => parseQuery(q), [q]);
  const term = useDebounced(parsed.term, 250);
  const ready = parsed.term.length >= MIN_SEARCH_LENGTH;
  const search = useEntitySearch(
    term,
    [
      "/people/athletes",
      "/finance/invoices",
      "/commerce/orders",
      "/schedule/calendar",
      "/enrollment/leads",
    ].some(canOpen),
  );

  const kindLabel = (k: string) => t.dynamic(`console.palette.entity.${k}`, k);
  const all = useMemo<SearchHit[]>(
    () => (term === parsed.term ? (search.data ?? []) : []),
    [search.data, term, parsed.term],
  );
  const activeKind = kind ?? parsed.kind;
  const shown = activeKind ? all.filter((h) => h.kind === activeKind) : all;
  const groups = groupHits(shown);
  const present = KIND_ORDER.filter((k) => all.some((h) => h.kind === k));

  const set = (next: { q?: string; kind?: string | null }) => {
    const p = new URLSearchParams(params);
    if (next.q !== undefined) {
      if (next.q) p.set("q", next.q);
      else p.delete("q");
    }
    if (next.kind !== undefined) {
      if (next.kind) p.set("kind", next.kind);
      else p.delete("kind");
    }
    setParams(p, { replace: true });
  };

  return (
    <PageShell
      variant="list"
      title={t("console.search.title")}
      description={t("console.search.description")}
      search={{
        value: q,
        onChange: (value) => set({ q: value }),
        label: t("console.search.field"),
        placeholder: t("console.palette.placeholder"),
      }}
    >
      {present.length > 1 ? (
        <div
          role="group"
          aria-label={t("console.palette.kinds")}
          className="mb-4 flex flex-wrap gap-1.5"
        >
          <button
            type="button"
            aria-pressed={!activeKind}
            onClick={() => set({ kind: null })}
            className="rounded-full px-3 py-1 type-small outline-none transition-colors hover:bg-surface-row-hover focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transition-none aria-pressed:bg-accent aria-pressed:text-accent-foreground"
          >
            {t("console.palette.kind.all")}
          </button>
          {present.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={activeKind === k}
              onClick={() => set({ kind: k })}
              className="rounded-full px-3 py-1 type-small outline-none transition-colors hover:bg-surface-row-hover focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transition-none aria-pressed:bg-accent aria-pressed:text-accent-foreground"
            >
              {kindLabel(k)}
            </button>
          ))}
        </div>
      ) : null}

      <div aria-live="polite" role="status" className="sr-only">
        {ready && search.isFetching ? t("console.palette.searching") : ""}
      </div>

      {!ready ? (
        <EmptyState
          icon={<Magnifier aria-hidden className="size-6" />}
          title={t("console.search.start.title")}
          why={t("console.search.start.why")}
        />
      ) : search.isError ? (
        <ErrorState error={search.error} onRetry={() => void search.refetch()} />
      ) : groups.length === 0 && !search.isFetching && term === parsed.term ? (
        <EmptyState
          icon={<Magnifier aria-hidden className="size-6" />}
          title={t("console.search.none.title", { text: parsed.term })}
          why={t("console.search.none.why")}
          action={
            <Button
              variant="secondary"
              onPress={() => assistant.open({ prompt: parsed.term, send: false })}
            >
              {t("console.palette.askAbout", { text: parsed.term })}
            </Button>
          }
        />
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map((g) => (
            <section key={g.kind} aria-labelledby={`search-kind-${g.kind}`}>
              <h2 className="mb-1 type-label text-muted" id={`search-kind-${g.kind}`}>
                {kindLabel(g.kind)} <span className="tabular-nums">({g.hits.length})</span>
              </h2>
              <ul className="divide-y divide-separator rounded-surface border border-separator bg-surface">
                {g.hits.map((h) => {
                  const href = hitHref(h);
                  const sub = subtitle(h);
                  return (
                    <li
                      key={`${h.kind}.${h.id}`}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5"
                    >
                      {kindIcon(h.kind)}
                      <div className="min-w-0 flex-1">
                        <div className="truncate">
                          <Highlight text={h.title} term={parsed.term} />
                        </div>
                        {sub ? (
                          <div className="type-small truncate text-muted">
                            <Highlight text={sub} term={parsed.term} />
                          </div>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1">
                        {href ? (
                          <Link
                            to={href}
                            aria-label={t("console.search.openRecord", { name: h.title })}
                            onClick={() =>
                              rememberRecentRecord(userId, {
                                href,
                                label: h.title,
                                kind: h.kind,
                              })
                            }
                            className="rounded-control px-2.5 py-1 type-small font-medium hover:bg-surface-row-hover focus-visible:outline-2 focus-visible:outline-focus"
                          >
                            {t("console.search.open")}
                          </Link>
                        ) : null}
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t("console.search.askAboutRecord", { name: h.title })}
                          onPress={() =>
                            assistant.open({
                              prompt: t("console.search.askPrompt", { name: h.title }),
                              send: false,
                            })
                          }
                        >
                          {t("console.search.ask")}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </PageShell>
  );
}
