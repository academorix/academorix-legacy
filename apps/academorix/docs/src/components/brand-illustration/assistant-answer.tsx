"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import {
  answerParagraphs,
  askAssistant,
  sourceHref,
  type AssistantResult,
} from "@/src/functions/assistant.mjs";
import { assistantSiteKey } from "@/src/functions/assistant-view";
import { COPY } from "@/src/constants/copy.constant";
import { langPath, type Lang } from "@/src/functions/i18n.function";
import { turnstileToken } from "@/src/functions/turnstile.mjs";

import { AiMark } from "./ai-mark";
import { ArrowIcon } from "../icons/icons";

type State = { kind: "asking" } | AssistantResult;

/**
 * The Help Centre Assistant's answer, inside the search dialog (ACA-2732; board help-canvas
 * "HelpSearch" frame 4; ui.md "Help Centre Assistant"): the question, "Written by Academorix AI from
 * the Help Centre", the answer with its source numbers, "From these pages" (each page a link in the
 * reader's language), the privacy line, Back and Contact support. The answer is plain text drawn
 * as React elements: nothing the model wrote becomes markup or a link; the links are the server's
 * cited pages. Nothing is kept once the dialog closes. While the backend asks for a Cloudflare
 * Turnstile check (ACA-2952), the question first gets a single-use token in this view's own box
 * (shown only when Cloudflare needs the person to act); no token, no question (an error state).
 */
export function AssistantAnswer({
  question,
  lang,
  onBack,
  onLeave,
}: {
  question: string;
  lang: Lang;
  /** Back to the search results. */
  onBack: () => void;
  /** A page link was followed: the dialog closes. */
  onLeave: () => void;
}) {
  const copy = COPY[lang].assistant;
  const [state, setState] = useState<State>({ kind: "asking" });
  const [picked, setPicked] = useState<number | null>(null);
  const rows = useRef(new Map<number, HTMLAnchorElement>());
  const headingId = useId();
  const noticeId = useId();
  const check = useRef<HTMLDivElement>(null);

  // One question per mount: the dialog keys this view by its question.
  useEffect(() => {
    const abort = new AbortController();
    void (async () => {
      // Fail closed: while the check is asked, a question without a token is not sent.
      const siteKey = await assistantSiteKey();
      let token: string | undefined;
      if (siteKey) {
        const got = check.current
          ? await turnstileToken({ siteKey, box: check.current, lang, signal: abort.signal })
          : null;
        if (!got) {
          if (!abort.signal.aborted) setState({ kind: "error" });
          return;
        }
        token = got;
      }
      const r = await askAssistant(question, lang, fetch, abort.signal, token);
      if (!abort.signal.aborted) setState(r);
    })();
    return () => abort.abort();
  }, [question, lang]);

  const pick = (n: number) => {
    setPicked((p) => (p === n ? null : n));
    rows.current.get(n)?.focus();
  };

  return (
    <section
      aria-describedby={noticeId}
      aria-labelledby={headingId}
      className="help-assistant"
      data-help-assistant-answer
    >
      <div className="flex items-center gap-2">
        <AiMark className="size-5" working={state.kind === "asking"} />
        <h2 className="text-base font-semibold" id={headingId}>
          {copy.open}
        </h2>
      </div>
      <AssistantNotice id={noticeId} lang={lang} />
      <div>
        <p className="text-xs text-fd-muted-foreground">{copy.asking}</p>
        <p className="font-medium">
          <bdi>{question}</bdi>
        </p>
      </div>
      {/* The Turnstile widget's box (ACA-2952): empty unless Cloudflare needs the person to act. */}
      <div className="flex justify-center empty:hidden" ref={check} />
      <div aria-live="polite" className="flex flex-col gap-3">
        {state.kind === "asking" ? (
          <p className="text-sm text-fd-muted-foreground" role="status">
            {copy.thinking}
          </p>
        ) : null}
        {state.kind === "answered" ? (
          <>
            <p className="flex items-center gap-1.5 text-xs text-fd-muted-foreground">
              <AiMark className="size-3" />
              {copy.byline}
            </p>
            <div className="flex flex-col gap-2 text-sm leading-relaxed">
              {answerParagraphs(state.answer, state.sources.length).map((segments, i) => (
                <p className="whitespace-pre-line" key={i}>
                  {segments.map((s, j) => {
                    if (s.type === "text") return <span key={j}>{s.text}</span>;
                    const source = state.sources[s.n - 1];
                    return source ? (
                      <button
                        aria-label={copy.source(s.n, source.title)}
                        aria-pressed={picked === s.n}
                        className="help-cite"
                        key={j}
                        onClick={() => pick(s.n)}
                        type="button"
                      >
                        {s.n}
                      </button>
                    ) : null;
                  })}
                </p>
              ))}
            </div>
            <h3 className="text-xs font-semibold text-fd-muted-foreground">
              {copy.fromPages} · {state.sources.length}
            </h3>
            <ol className="flex flex-col gap-1">
              {state.sources.map((s) => (
                <li key={s.n}>
                  <Link
                    aria-current={picked === s.n ? "true" : undefined}
                    className="help-row flex min-h-11 items-center gap-2.5 rounded-[4px] px-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--focus)"
                    href={sourceHref(s.path, lang)}
                    onClick={onLeave}
                    ref={(el) => {
                      if (el) rows.current.set(s.n, el);
                      else rows.current.delete(s.n);
                    }}
                  >
                    <span aria-hidden className="help-cite-number">
                      {s.n}
                    </span>
                    <span className="min-w-0 flex-1">{s.title}</span>
                    <ArrowIcon className="size-4 shrink-0 text-fd-muted-foreground rtl:-scale-x-100" />
                  </Link>
                </li>
              ))}
            </ol>
          </>
        ) : null}
        {state.kind === "declined" ? <p className="text-sm">{state.answer}</p> : null}
        {state.kind === "not_found" ? <p className="text-sm">{copy.notFound}</p> : null}
        {state.kind === "limited" ? <p className="text-sm">{copy.limited}</p> : null}
        {state.kind === "off" || state.kind === "error" ? (
          <p className="text-sm">{copy.unavailable}</p>
        ) : null}
      </div>
      <p className="text-xs text-fd-muted-foreground">{copy.privacy}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button className="help-button" onClick={onBack} type="button">
          {copy.back}
        </button>
        <Link
          className="help-button"
          href={langPath("/troubleshooting/contact-support", lang)}
          onClick={onLeave}
        >
          {copy.contact}
        </Link>
      </div>
    </section>
  );
}

/**
 * The Assistant view before a question is typed (opened from the top bar): the mark, what to do,
 * and the privacy line.
 */
export function AssistantPrompt({ lang }: { lang: Lang }) {
  const copy = COPY[lang].assistant;
  const headingId = useId();
  const noticeId = useId();
  return (
    <section
      aria-describedby={noticeId}
      aria-labelledby={headingId}
      className="help-assistant"
      data-help-assistant-prompt
    >
      <div className="flex items-center gap-2">
        <AiMark className="size-5" />
        <h2 className="text-base font-semibold" id={headingId}>
          {copy.open}
        </h2>
      </div>
      <AssistantNotice id={noticeId} lang={lang} />
      <p className="text-sm">{copy.emptyPrompt}</p>
      <p className="text-xs text-fd-muted-foreground">{copy.privacy}</p>
    </section>
  );
}

/** The search dialog's "Ask the Assistant" row: the mark, the row's words, then the typed question. */
export function AskRow({ lang, question }: { lang: Lang; question: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <AiMark className="size-4" />
      <span className="flex min-w-0 flex-col">
        <span className="text-xs text-fd-muted-foreground">{COPY[lang].assistant.askRow}</span>
        <span className="truncate font-medium">
          <bdi>{question}</bdi>
        </span>
        <AssistantNotice as="span" lang={lang} />
      </span>
    </span>
  );
}

/**
 * The notice line (ACA-3153, owner decision 2 Dec 2026): no personal details, answered by
 * Academorix AI, processed in the US or EU, not used to train models. Above the Assistant's words
 * before the first question (the prompt and the "Ask the Assistant" row, whose words a screen reader
 * reads with the row) and on the answer view, where it is the section's description. The quiet
 * privacy-line style (ui.md "Help Centre Assistant"); the approved English inside another language
 * says so (`lang="en" dir="ltr"`).
 */
function AssistantNotice({ as = "p", id, lang }: { as?: "p" | "span"; id?: string; lang: Lang }) {
  const copy = COPY[lang].assistant;
  const Tag = as;
  return (
    <Tag className="block text-xs text-fd-muted-foreground" data-help-notice="" id={id}>
      <span dir={copy.noticeLang ? "ltr" : undefined} lang={copy.noticeLang}>
        {copy.notice}
      </span>
    </Tag>
  );
}
