"use client";

import { CircleInfo, Clock, TriangleExclamation, Xmark } from "@gravity-ui/icons";
import { Button, Input, Label, TextField } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { AiMark } from "@/components/land/brand/ai-mark";
import { More } from "@/components/land/kit/base";
import { localePath, type Locale } from "@/lib/i18n/locale";

import { HELP_CHAT_COPY } from "./help-chat-copy";

/*
 * The public website's help chat (phase 4, plan ai-full-scope §11, flag `ai.publicHelp`, off):
 * a floating launcher at the bottom end corner that opens a side panel beside the page (no scrim:
 * it works with the page, docs/standards/ui.md "Overlays"). It answers questions from the public
 * marketing pages only (app/api/help → `POST /assistant/public/help`) and shows itself only when
 * the backend says the chat is on; nothing is kept in the browser beyond the open panel. The AI
 * mark is the brand's slanted speed bars (`@academorix/brand/ai-mark`), never a sparkle; an answer
 * says who wrote it (Academorix AI, or the site itself for health and safeguarding questions), and
 * every state has words, not only colour. Board: LandHelpChat (canvas v18).
 */

interface Turn {
  q: string;
  a: string;
  ai: boolean;
  /** Answered by the backend's own words (health or safeguarding), no model call. */
  local: boolean;
}

export function HelpChat({ locale }: { locale: Locale }) {
  const copy = HELP_CHAT_COPY[locale];
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The question asked once the visitor was over the hourly limit (429): shown, then the field rests.
  const [limitedQ, setLimitedQ] = useState<string | null>(null);
  const limited = limitedQ !== null;
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  // Set on close: focus goes back to the launcher once it shows again.
  const returnFocus = useRef(false);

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
    else if (returnFocus.current) {
      returnFocus.current = false;
      launcher.current?.focus();
    }
  }, [open]);

  // The newest turn, the thinking line or a notice stays in view.
  useEffect(() => {
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, busy, limitedQ, error]);

  // Escape closes the panel while focus is in it, or nowhere (a field that just turned disabled).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const at = document.activeElement;
      if (at && at !== document.body && !panel.current?.contains(at)) return;
      returnFocus.current = true;
      setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!enabled) return null;

  function close() {
    returnFocus.current = true;
    setOpen(false);
  }

  async function send(raw: string) {
    const q = raw.trim();
    if (!q || busy || limited) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch("/api/help", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: q, locale }),
      });
      const b = (await r.json().catch(() => ({}))) as {
        answer?: string;
        aiGenerated?: boolean;
        local?: boolean;
      };
      if (r.status === 429) {
        setLimitedQ(q);
        setQuestion("");
      } else if (!r.ok || !b.answer) setError(copy.error);
      else {
        setTurns((t) => [
          ...t.slice(-5),
          { q, a: b.answer!, ai: b.aiGenerated === true, local: b.local === true },
        ]);
        setQuestion("");
      }
    } catch {
      setError(copy.error);
    } finally {
      setBusy(false);
    }
  }

  function ask(e: FormEvent) {
    e.preventDefault();
    void send(question);
  }

  const pending = busy ? question.trim() || null : null;

  return (
    <div className="ld-chat-dock">
      {open ? (
        <section
          aria-labelledby={titleId}
          aria-modal="false"
          className="ld-chat"
          ref={panel}
          role="dialog"
        >
          <header className="ld-chat-h">
            <AiMark className="ld-chat-mark size-5" />
            <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold" id={titleId}>
              {copy.title}
            </h2>
            <Button
              isIconOnly
              aria-label={copy.close}
              className="rounded-(--radius)"
              size="sm"
              variant="ghost"
              onPress={close}
            >
              <Xmark aria-hidden="true" className="size-4" />
            </Button>
          </header>

          <div aria-live="polite" className="ld-chat-b" ref={log}>
            {turns.length === 0 ? (
              <>
                <p className="ld-small text-muted">{copy.intro}</p>
                {limited ? null : (
                  <div className="flex flex-col items-start gap-2">
                    <p className="ld-label">{copy.try}</p>
                    <ul className="flex flex-col items-start gap-2">
                      {copy.suggestions.map((s) => (
                        <li key={s}>
                          <button
                            className="ld-chip"
                            disabled={busy}
                            type="button"
                            onClick={() => {
                              setQuestion(s);
                              void send(s);
                            }}
                          >
                            {s}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            ) : null}

            {turns.map((t, i) => (
              <div className="flex flex-col gap-3" key={i}>
                <p className="ld-chat-q">{t.q}</p>
                <div className={cn("ld-ans", t.local ? "local" : t.ai && "ai")}>
                  {t.local ? (
                    <span className="ld-src-line">
                      <CircleInfo aria-hidden="true" className="size-3.5" />
                      {copy.localLabel}
                    </span>
                  ) : t.ai ? (
                    <span className="ld-src-line">
                      <AiMark className="ld-chat-mark size-4" />
                      {copy.aiLabel}
                    </span>
                  ) : null}
                  <p className="whitespace-pre-line">{t.a}</p>
                  {t.ai && locale !== "en" ? (
                    <span className="ld-st w-fit">
                      <CircleInfo aria-hidden="true" />
                      {copy.englishSource}
                    </span>
                  ) : null}
                </div>
              </div>
            ))}

            {busy ? (
              <div className="flex flex-col gap-3">
                {pending ? <p className="ld-chat-q">{pending}</p> : null}
                <div className="ld-ans">
                  <span className="ld-src-line">
                    <AiMark working className="ld-chat-mark size-4" />
                    {copy.thinking}
                  </span>
                  <span aria-hidden="true" className="ld-chat-run" />
                </div>
              </div>
            ) : null}

            {limited ? (
              <div className="flex flex-col gap-3">
                <p className="ld-chat-q">{limitedQ}</p>
                <p className="ld-chat-note warn" role="status">
                  <Clock aria-hidden="true" />
                  <span>{copy.limited}</span>
                </p>
                <More href={localePath("/contact", locale)} track="help-chat.contact">
                  {copy.contact}
                </More>
              </div>
            ) : null}

            {error ? (
              <p className="ld-chat-note bad" role="alert">
                <TriangleExclamation aria-hidden="true" />
                <span>{error}</span>
              </p>
            ) : null}
          </div>

          <form className="ld-chat-f" onSubmit={ask}>
            <TextField
              className="flex flex-col gap-1.5"
              isDisabled={limited}
              maxLength={500}
              name="question"
              value={question}
              onChange={setQuestion}
            >
              <Label>{copy.label}</Label>
              <div className="flex items-center gap-2">
                <Input
                  className="min-w-0 flex-1"
                  placeholder={
                    limited
                      ? copy.limitedPlaceholder
                      : turns.length
                        ? copy.followUp
                        : copy.placeholder
                  }
                  ref={input}
                />
                <Button
                  className="shrink-0 rounded-(--radius)"
                  isDisabled={limited || !question.trim()}
                  isPending={busy}
                  type="submit"
                  variant="secondary"
                >
                  {copy.send}
                </Button>
              </div>
            </TextField>
            {limited ? null : (
              <p className="ld-fine flex items-start gap-1.5">
                <CircleInfo aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
                <span>{copy.note}</span>
              </p>
            )}
          </form>
        </section>
      ) : null}
      {/* states: hover, pressed, focus-visible and loading are in styles/land/flows.css (.ld-chat-btn) */}
      <button
        aria-expanded={open}
        aria-haspopup="dialog"
        className="ld-chat-btn"
        hidden={open}
        ref={launcher}
        type="button"
        onClick={() => setOpen(true)}
      >
        <AiMark className="ld-chat-btn-mark size-5" />
        {copy.open}
      </button>
    </div>
  );
}
