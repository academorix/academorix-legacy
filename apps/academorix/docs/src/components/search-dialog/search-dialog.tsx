"use client";

import { useStaticSearch } from "fumadocs-core/search/client/orama-static";
import type { SharedProps } from "fumadocs-ui/contexts/search";
import { useI18n } from "fumadocs-ui/contexts/i18n";
import {
  SearchDialog,
  SearchDialogClose,
  SearchDialogContent,
  SearchDialogHeader,
  SearchDialogIcon,
  SearchDialogInput,
  SearchDialogList,
  SearchDialogListItem,
  SearchDialogOverlay,
  type SearchItemType,
} from "fumadocs-ui/components/dialog/search";
import { useEffect, useState } from "react";

import { cleanAskQuestion, offersAsk } from "@/src/functions/assistant.mjs";
import { ASK_EVENT } from "@/src/functions/assistant-view";
import { guideVisual } from "@/src/functions/guides.function";
import { isLang } from "@/src/functions/i18n.function";

import { AskRow, AssistantAnswer, AssistantPrompt } from "../brand-illustration/assistant-answer";
import { GuideFrame } from "../guide-frame/guide-frame";
import { useAssistantOn } from "../brand-illustration/use-assistant";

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
      <span className="flex min-w-0 flex-col">
        {section ? <span className="text-xs text-fd-muted-foreground">{section}</span> : null}
        <span className="font-medium">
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
 * file written at build (`/api/search`, src/app/api/search/route.ts) and searched in the browser,
 * filtered to the page's language; no search service, no query leaves the browser. A guide's result
 * shows its thumbnail (ACA-2351).
 *
 * The Help Centre Assistant (ACA-2732; board help-canvas "HelpSearch" frame 4): while the backend
 * has it on, a typed search also offers "Ask the Assistant, help pages only" (after the results;
 * first when the dialog was opened from the top bar's "Ask the Assistant"). Only choosing that row
 * sends the words, to this site's `/api/assistant`; the answer replaces the list in the same dialog,
 * and typing again goes back to the results. Off, the dialog is exactly the search it was.
 */
export default function HelpSearchDialog(props: SharedProps) {
  const { locale } = useI18n();
  const lang = isLang(locale) ? locale : "en";
  const search = useStaticSearch({ from: "/api/search", locale });
  const assistant = useAssistantOn();
  /** Whether this opening started on the Assistant (the top bar's button). */
  const [askFirst, setAskFirst] = useState(false);
  /** The question in the answer view; null shows the results. */
  const [asked, setAsked] = useState<string | null>(null);
  const { open, onOpenChange } = props;

  // Closing (any way: Escape, the backdrop, Ctrl K) forgets the question and the way it opened.
  const [seenOpen, setSeenOpen] = useState(open);
  if (seenOpen !== open) {
    setSeenOpen(open);
    if (!open) {
      setAsked(null);
      setAskFirst(false);
    }
  }

  // The top bar's "Ask the Assistant" says so just before it opens the dialog.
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
  const results = search.search.trim() ? (search.data?.items ?? []) : null;
  const items =
    askItem && results ? (askFirst ? [askItem, ...results] : [...results, askItem]) : undefined;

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
      <SearchDialogContent>
        <SearchDialogHeader>
          <SearchDialogIcon />
          <SearchDialogInput />
          <SearchDialogClose />
        </SearchDialogHeader>
        {asked !== null ? (
          <AssistantAnswer
            key={asked}
            lang={lang}
            onBack={() => setAsked(null)}
            onLeave={() => onOpenChange(false)}
            question={asked}
          />
        ) : assistant && askFirst && !search.search.trim() ? (
          <AssistantPrompt lang={lang} />
        ) : (
          <SearchDialogList Item={ResultItem} items={items} />
        )}
      </SearchDialogContent>
    </SearchDialog>
  );
}
