"use client";

import Link from "fumadocs-core/link";
import { useStaticSearch } from "fumadocs-core/search/client/orama-static";
import type { SharedProps, TagItem } from "fumadocs-ui/contexts/search";
import {
  SearchDialog,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogFooter,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogListItem,
  SearchDialogOverlay,
  TagsList,
  TagsListItem,
  type SearchItemType,
} from "fumadocs-ui/components/dialog/search";
import { useEffect, useMemo, useState } from "react";

import { cleanAskQuestion, offersAsk } from "@/src/functions/assistant.mjs";
import { ASK_EVENT } from "@/src/functions/assistant-view";
import { CHROME, fill } from "@/src/functions/chrome-copy";
import { guideVisual } from "@/src/functions/guides.function";
import { groupByProduct, type GroupHead } from "@/src/functions/search-groups";
import { SHELL } from "@/src/functions/shell-copy";

import { AskRow, AssistantAnswer, AssistantPrompt } from "../brand-illustration/assistant-answer";
import { GuideFrame } from "../guide-frame/guide-frame";
import { LineIcon } from "../brand-illustration/line-icons";
import { ProductMark } from "../brand-illustration/product-mark";
import { SearchEmpty } from "../brand-illustration/search-empty";
import { useSearchStart } from "../brand-illustration/search-start";
import { useAssistantOn } from "../brand-illustration/use-assistant";
import { useHelpLang } from "../brand-illustration/use-help-lang";

/** A product group's head (Help canvas v3 `.hp-dlg-grp`): its mark, its name, its page count. */
function GroupHeading({ head, label }: { head: GroupHead; label: string }) {
  return (
    <div className="help-dlg-grp" role="presentation" title={label}>
      <ProductMark product={head.product} />
      {head.name}
      <span className="help-dlg-grp-n">{head.count}</span>
    </div>
  );
}

/**
 * A result row (ACA-2351). A guide leads with its 96 px thumbnail, its section above its title;
 * heading and text matches under it stay as Fumadocs draws them. Every row takes the help centre's
 * one selected look (`.help-row`: a pale tint and a ring on the highlighted row, never only a colour).
 */
function ResultItem({ item, onClick }: { item: SearchItemType; onClick: () => void }) {
  if (item.type !== "page") {
    return <SearchDialogListItem className="help-row" item={item} onClick={onClick} />;
  }
  const visual = guideVisual(item.url);
  const section = item.breadcrumbs?.at(-1);
  return (
    <SearchDialogListItem className="help-row help-result" item={item} onClick={onClick}>
      <GuideFrame kind={visual.frame} name={visual.picture} size="thumb" />
      <span className="help-result-text">
        {section ? <span className="help-result-section">{section}</span> : null}
        <span className="help-result-title">
          {typeof item.content === "string" ? item.content : null}
        </span>
      </span>
    </SearchDialogListItem>
  );
}

/** The id of the "Ask the Assistant" row (a Fumadocs action item). */
const ASK_ITEM = "help-ask-assistant";

/**
 * Set when the ask row is chosen: Fumadocs closes the dialog after any choice, and this one close is
 * skipped so the answer shows in the same dialog. One dialog per page, so one flag.
 */
let keepOpenOnce = false;

/**
 * The help centre search (⌘K / Ctrl K): Fumadocs' built-in static search. The index is one JSON
 * file written at build (`/api/search`, app/api/search/route.ts) and searched in the browser,
 * filtered to the page's language and, with Fumadocs' `TagsList`, to one product (Help canvas v3
 * search board: "All products" first, then one pill per product tab with its mark; ACA-2692). When
 * nothing matches, the board's §3 says so in the reader's language and, with a product chosen,
 * names it and offers "Search all products" (components/search-empty.tsx). Results are grouped by
 * product, each group headed by its name and page count (lib/search-groups.ts); with nothing typed
 * the dialog shows "Start here by role" and "Popular" (lib/start-lists.ts, the 404's lists, through
 * components/search-start.tsx). No search service; no query leaves the browser, and the footer says
 * so. The product tags arrive as Fumadocs' own `tags` dialog option (`RootProvider search.options`,
 * app/[lang]/layout.tsx).
 *
 * The Help Centre Assistant (ACA-2732; board help-canvas "HelpSearch" frame 4): while the backend
 * has it on, a typed search also offers "Ask the Assistant, help pages only" (after the results;
 * first when the dialog was opened from a button that asks for the Assistant). Only choosing that
 * row sends the words, to this site's `/api/assistant`; the answer replaces the list in the same
 * dialog, and typing again goes back to the results. Off, the dialog is exactly the search it was.
 */
export default function HelpSearchDialog({
  tags = [],
  ...props
}: SharedProps & { tags?: TagItem[] }) {
  const lang = useHelpLang();
  const start = useSearchStart();
  const words = CHROME[lang].search;
  const [tag, setTag] = useState<string | undefined>();
  const search = useStaticSearch({ from: "/api/search", locale: lang, tag });
  const typed = search.search.trim() !== "";
  const names = useMemo(() => Object.fromEntries(tags.map((t) => [t.value, t.name])), [tags]);
  const grouped = useMemo(
    () => (search.data ? groupByProduct(search.data.items, names) : undefined),
    [search.data, names],
  );
  const assistant = useAssistantOn();
  /** Whether this opening started on the Assistant (a button that asks for it). */
  const [askFirst, setAskFirst] = useState(false);
  /** The question in the answer view; null shows the results. */
  const [asked, setAsked] = useState<string | null>(null);
  const { open, onOpenChange } = props;
  const close = () => onOpenChange(false);

  // Closing (any way: Escape, the backdrop, Ctrl K) forgets the question and the way it opened.
  const [seenOpen, setSeenOpen] = useState(open);
  if (seenOpen !== open) {
    setSeenOpen(open);
    if (!open) {
      setAsked(null);
      setAskFirst(false);
    }
  }

  // A button that asks for the Assistant says so just before it opens the dialog.
  useEffect(() => {
    const onAsk = () => setAskFirst(true);
    window.addEventListener(ASK_EVENT, onAsk);
    return () => window.removeEventListener(ASK_EVENT, onAsk);
  }, []);

  const question = cleanAskQuestion(search.search);
  const askItem: SearchItemType | null =
    question && offersAsk(assistant, search.search)
      ? {
          id: ASK_ITEM,
          type: "action",
          node: <AskRow lang={lang} question={question} />,
          onSelect: () => {
            keepOpenOnce = true;
            setAsked(question);
          },
        }
      : null;
  const results = typed ? grouped?.items : null;
  const items =
    askItem && typed
      ? askFirst
        ? [askItem, ...(results ?? [])]
        : [...(results ?? []), askItem]
      : results;

  return (
    <SearchDialog
      {...search}
      {...props}
      onOpenChange={(next) => {
        if (!next && keepOpenOnce) {
          keepOpenOnce = false;
          return;
        }
        onOpenChange(next);
      }}
      onSearchChange={(value) => {
        setAsked(null);
        search.onSearchChange(value);
      }}
    >
      <SearchDialogOverlay />
      <SearchDialogContent className="help-search">
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          {/* The esc key on a keyboard; a phone's full-screen search shows "Cancel" instead. */}
          <SearchDialogClose className="help-search-close">
            <span className="help-close-esc">esc</span>
            <span className="help-close-cancel">{words.cancel}</span>
          </SearchDialogClose>
        </SearchDialogHeader>
        {asked !== null ? (
          <AssistantAnswer
            key={asked}
            lang={lang}
            onBack={() => setAsked(null)}
            onLeave={close}
            question={asked}
          />
        ) : assistant && askFirst && !typed ? (
          <AssistantPrompt lang={lang} />
        ) : (
          <>
            <TagsList
              aria-label={words.filters}
              allowClear
              className="help-search-tags"
              onTagChange={setTag}
              role="group"
              tag={tag}
            >
              <button
                aria-pressed={tag === undefined}
                className="help-pill help-row"
                data-active={tag === undefined || undefined}
                type="button"
                onClick={() => setTag(undefined)}
              >
                {words.allProducts}
              </button>
              {tags.map((t) => (
                <TagsListItem
                  key={t.value}
                  aria-pressed={tag === t.value}
                  className="help-pill help-row"
                  tabIndex={0}
                  value={t.value}
                >
                  <ProductMark product={t.value} />
                  {t.name}
                </TagsListItem>
              ))}
            </TagsList>
            {!typed && start ? (
              <div className="help-dlg-start">
                <nav aria-label={words.startByRole}>
                  <p className="help-dlg-start-h">{words.startByRole}</p>
                  <ul className="help-tags">
                    {start.roles.map((r) => (
                      <li key={r.url}>
                        <Link className="help-pill help-row" href={r.url} onClick={close}>
                          {r.title}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
                <nav aria-label={words.popular}>
                  <p className="help-dlg-start-h">{words.popular}</p>
                  <ul className="help-dlg-popular">
                    {start.popular.map((p) => (
                      <li key={p.url}>
                        <Link className="help-srow help-row" href={p.url} onClick={close}>
                          <span className="help-pic" data-size="sm">
                            <ProductMark product={p.product} />
                          </span>
                          <span className="help-srow-title">
                            <span className="help-result-title">{p.title}</span>
                            <span className="help-result-section">
                              {names[p.product] ?? p.product} · {p.section}
                            </span>
                          </span>
                          <LineIcon className="help-srow-chev" name="chevronEnd" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
              </div>
            ) : null}
            <SearchDialogList
              Empty={() => (
                <SearchEmpty
                  contact={SHELL[lang].header.contact}
                  product={tags.find((t) => t.value === tag)}
                  q={search.search}
                  words={words}
                  onSearchAll={() => setTag(undefined)}
                />
              )}
              Item={({ item, onClick }) => {
                const head = grouped?.heads.get(item.id);
                return (
                  <>
                    {head ? (
                      <GroupHeading
                        head={head}
                        label={fill(words.groupLabel, { product: head.name, n: head.count })}
                      />
                    ) : null}
                    <ResultItem item={item} onClick={onClick} />
                  </>
                );
              }}
              items={items}
            />
          </>
        )}
        <SearchDialogFooter className="help-search-foot">
          <span className="help-search-keys">
            <kbd>↑</kbd>
            <kbd>↓</kbd>
            {words.move}
          </span>
          <span className="help-search-keys">
            <kbd>↵</kbd>
            {words.open}
          </span>
          <span className="help-search-keys">
            <kbd>esc</kbd>
            {words.close}
          </span>
          <span className="help-search-private">{words.private}</span>
        </SearchDialogFooter>
      </SearchDialogContent>
    </SearchDialog>
  );
}
