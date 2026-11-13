"use client";

import {
  AI_MARK_BALL,
  AI_MARK_BARS,
  AI_MARK_LEAN,
  AI_MARK_VIEWBOX,
} from "@academorix/brand/ai-mark";
import { Button } from "@heroui/react";
import { cn } from "@heroui/styles";
import { createElement, useEffect, useId, useRef, useState, type FormEvent } from "react";

import type { Locale } from "@/lib/i18n/locale";

import { HELP_CHAT_COPY } from "./help-chat-copy";

/*
 * The public website's help chat (phase 4, plan ai-full-scope §11, flag `ai.publicHelp`, off):
 * a small panel at the reading-end corner that answers questions from the public marketing pages
 * only (app/api/help → `POST /assistant/public/help`). It shows itself only when the backend says
 * the chat is on; nothing is kept in the browser beyond the open panel. The AI mark is the brand's
 * slanted speed bars (`@academorix/brand/ai-mark`, `--ai-ink`), never a sparkle; the answer is
 * labelled as written by Academorix AI, and every state has words, not only colour.
 */

function Mark({ working = false }: { working?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      className={cn(
        "size-4 shrink-0 fill-current text-(--ai-ink) rtl:-scale-x-100",
        working && "ai-thinking",
      )}
      viewBox={AI_MARK_VIEWBOX}
    >
      <g className="ai-mark-bars" transform={AI_MARK_LEAN}>
        {AI_MARK_BARS.map((bar, i) => createElement(bar.tag, { key: i, ...bar.attrs }))}
      </g>
      {createElement(AI_MARK_BALL.tag, AI_MARK_BALL.attrs)}
    </svg>
  );
}

interface Turn {
  q: string;
  a: string;
  ai: boolean;
}

export function HelpChat({ locale }: { locale: Locale }) {
  const copy = HELP_CHAT_COPY[locale];
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const titleId = useId();
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/help", { cache: "no-store" })
      .then((r) => r.json())
      .then((b: { enabled?: boolean }) => live && setEnabled(b.enabled === true))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  if (!enabled) return null;

  async function ask(e: FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/help", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: q, locale }),
      });
      const b = (await r.json().catch(() => ({}))) as { answer?: string; aiGenerated?: boolean };
      if (r.status === 429) setError(copy.limited);
      else if (!r.ok || !b.answer) setError(copy.error);
      else {
        setTurns((t) => [...t.slice(-5), { q, a: b.answer!, ai: b.aiGenerated === true }]);
        setQuestion("");
      }
    } catch {
      setError(copy.error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed end-4 bottom-4 z-40 flex flex-col items-end gap-3">
      {open ? (
        <section
          aria-labelledby={titleId}
          className="flex max-h-[70vh] w-[min(24rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-(--radius) border border-border bg-surface text-foreground shadow-lg"
          role="dialog"
        >
          <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold" id={titleId}>
              <Mark />
              {copy.title}
            </h2>
            <Button
              aria-label={copy.close}
              size="sm"
              variant="ghost"
              onPress={() => setOpen(false)}
            >
              ×
            </Button>
          </header>
          <div aria-live="polite" className="flex-1 space-y-4 overflow-y-auto px-4 py-3 text-sm">
            <p className="text-muted">{copy.intro}</p>
            {turns.map((t, i) => (
              <div className="space-y-2" key={i}>
                <p className="ms-auto w-fit max-w-[85%] rounded-(--radius) bg-surface-secondary px-3 py-2">
                  {t.q}
                </p>
                <div className="space-y-1">
                  <p className="whitespace-pre-line">{t.a}</p>
                  {t.ai ? (
                    <p className="flex items-center gap-1 text-xs text-muted">
                      <Mark />
                      {copy.aiLabel}
                    </p>
                  ) : null}
                </div>
              </div>
            ))}
            {busy ? (
              <p className="flex items-center gap-2 text-muted">
                <Mark working />
                {copy.thinking}
              </p>
            ) : null}
            {error ? (
              <p className="text-danger" role="alert">
                {error}
              </p>
            ) : null}
          </div>
          <form className="space-y-2 border-t border-border px-4 py-3" onSubmit={ask}>
            <label className="sr-only" htmlFor={inputId}>
              {copy.label}
            </label>
            <textarea
              className="w-full resize-none rounded-(--radius) border border-border bg-background px-3 py-2 text-sm focus:outline-2 focus:outline-focus"
              id={inputId}
              maxLength={500}
              placeholder={copy.placeholder}
              ref={input}
              rows={2}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted">{copy.note}</p>
              <Button isDisabled={busy || !question.trim()} size="sm" type="submit">
                {copy.send}
              </Button>
            </div>
          </form>
        </section>
      ) : null}
      <span className="ai-edge rounded-(--radius)">
        <Button
          aria-expanded={open}
          className="gap-2 [--button-bg:var(--surface)] [--button-fg:var(--foreground)]"
          onPress={() => setOpen((o) => !o)}
        >
          <Mark />
          {copy.open}
        </Button>
      </span>
    </div>
  );
}
