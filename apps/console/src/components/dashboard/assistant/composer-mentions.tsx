import { useEntitySearch } from "@academorix/api/react";
import { useEffect, useMemo, useState, type KeyboardEvent, type RefObject } from "react";

import { useT } from "@/components/i18n/i18n";

import { useDebounced } from "../filters";
import { insertMention, mentionAt, mentionHits, type MentionQuery } from "./composer-model";

/*
 * The composer's "@" menu: type "@" and a few letters, pick a team or session (never an athlete), and its
 * name is written into the question as plain text (the chat endpoint takes no mention field; the
 * model reads the words, the person's grants decide what it may then read). Hits come from the
 * command-centre entity search, so the server only answers what this person may already see.
 */

export function useMention({
  draft,
  setDraft,
  box,
  enabled,
}: {
  draft: string;
  setDraft: (v: string) => void;
  box: RefObject<HTMLElement | null>;
  enabled: boolean;
}) {
  const [caret, setCaret] = useState(0);
  const [dismissedAt, setDismissedAt] = useState<number | null>(null);
  const [active, setActive] = useState(0);

  const area = () => box.current?.querySelector("textarea") ?? null;

  useEffect(() => {
    const read = () => {
      const el = area();
      if (el && document.activeElement === el) setCaret(el.selectionStart ?? el.value.length);
    };
    read();
    document.addEventListener("selectionchange", read);
    return () => document.removeEventListener("selectionchange", read);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft]);

  const mention: MentionQuery | null = enabled ? mentionAt(draft, caret) : null;
  const open = mention !== null && dismissedAt !== mention.start;
  const term = useDebounced(mention?.query ?? "", 200);
  const search = useEntitySearch(term, open);
  const hits = useMemo(
    () => (open && term === mention?.query ? mentionHits(search.data ?? []) : []),
    [open, term, mention?.query, search.data],
  );
  useEffect(() => setActive(0), [term]);

  const pick = (title: string) => {
    if (!mention) return;
    const next = insertMention(draft, mention, caret, title);
    setDraft(next.text);
    setCaret(next.caret);
    requestAnimationFrame(() => {
      const el = area();
      el?.focus();
      el?.setSelectionRange(next.caret, next.caret);
    });
  };

  /** Capture phase on the composer's wrapper: keys steer the menu before the input sees them. */
  const onKeyDownCapture = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setDismissedAt(mention!.start);
      return;
    }
    if (!hits.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      e.stopPropagation();
      pick(hits[active]!.title);
    }
  };

  return {
    open,
    term,
    hits,
    active,
    setActive,
    pick,
    onKeyDownCapture,
    pending: search.isFetching,
  };
}

export function MentionMenu({ mention }: { mention: ReturnType<typeof useMention> }) {
  const t = useT();
  if (!mention.open || mention.term.trim().length < 2) return null;
  return (
    <div
      aria-label={t("console.assistant.mention.label")}
      className="mb-1 flex flex-col gap-0.5 rounded-surface border border-separator bg-surface p-1 shadow-overlay"
      data-testid="assistant-mention-menu"
      role="listbox"
    >
      {mention.hits.length === 0 ? (
        <span className="type-small px-2 py-1.5 text-muted" role="status">
          {mention.pending
            ? t("console.assistant.mention.searching")
            : t("console.assistant.mention.empty")}
        </span>
      ) : (
        mention.hits.map((h, i) => (
          <button
            key={`${h.kind}:${h.id}`}
            aria-selected={i === mention.active}
            className={`group flex min-h-11 w-full items-center gap-2 rounded-control px-2 text-start sm:min-h-9 ${
              i === mention.active ? "bg-surface-selected" : ""
            }`}
            role="option"
            type="button"
            onClick={() => mention.pick(h.title)}
            onMouseEnter={() => mention.setActive(i)}
          >
            <span className="type-small min-w-0 flex-1 truncate text-foreground group-aria-selected:font-semibold">
              {h.title}
            </span>
            <span className="type-small shrink-0 text-muted">
              {t.dynamic(`console.assistant.mention.kind.${h.kind}`, h.kind)}
            </span>
          </button>
        ))
      )}
    </div>
  );
}
