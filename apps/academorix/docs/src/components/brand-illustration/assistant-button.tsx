"use client";

import { useSearchContext } from "fumadocs-ui/contexts/search";

import { requestAskView } from "@/src/functions/assistant-view";
import { COPY } from "@/src/constants/copy.constant";
import type { Lang } from "@/src/functions/i18n.function";

import { AiMark } from "./ai-mark";
import { useAssistantOn } from "./use-assistant";

/**
 * "Ask the Assistant" in the top bar and the phone menu (ACA-2732; ui.md "Help Centre Assistant"):
 * it opens the search dialog on the Assistant. Shown only while the backend has the Assistant on;
 * off, there is no button at all.
 */
export function AssistantButton({ lang }: { lang: Lang }) {
  const on = useAssistantOn();
  const { enabled, setOpenSearch } = useSearchContext();
  if (!on || !enabled) return null;
  return (
    <button
      className="help-row inline-flex min-h-11 w-full items-center gap-2 rounded-[4px] px-2 text-start text-sm font-medium text-fd-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus)"
      data-help-assistant
      onClick={() => {
        requestAskView();
        setOpenSearch(true);
      }}
      type="button"
    >
      <AiMark className="size-4" />
      <span>{COPY[lang].assistant.open}</span>
    </button>
  );
}
