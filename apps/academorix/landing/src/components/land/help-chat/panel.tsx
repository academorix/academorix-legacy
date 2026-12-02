"use client";

import { CircleInfo, CirclePause, Clock, TriangleExclamation, Xmark } from "@gravity-ui/icons";
import { Button, Input, Label, TextField } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { legalLangAttrs } from "@/src/constants/marketing/content/legal-words.constant";
import type { Locale } from "@/src/functions/i18n/locale.function";
import type { HelpChatCopy } from "@/src/constants/marketing/content/schema/site.constant";

import { AiMark } from "../brand/ai-mark";
import { More } from "../kit/base";
import { askHelp, type HelpAnswer } from "./ask";
import { turnstileToken } from "./turnstile";

/*
 * The panel of "Ask Academorix AI" (board LandHelpChat, states 2 to 5 and 7), loaded on the first
 * press of the launcher. A side panel at the bottom end corner (a full-width sheet on phones):
 * focus moves in and is kept inside while it is open, Escape and the close button close it, and
 * focus returns to the launcher. The conversation is a polite live log. Every answer says who
 * wrote it: Academorix AI from the public pages, or the site itself without AI (health, injuries
 * or safeguarding; the backend answers those with fixed words and no model call). Nothing is
 * stored in the browser and no analytics event carries a question. While the backend asks for a
 * Cloudflare Turnstile check (`siteKey`, ACA-2952), each question first gets a single-use token in
 * the panel's own box (shown only when Cloudflare needs the person to act); no token, no question.
 * Above the field, from the first view, the notice line (ACA-3153): no personal details, answered by
 * Academorix AI, processed in the US or EU, not used to train models.
 */

type Turn =
  | { id: number; q: string; kind: "pending" }
  | { id: number; q: string; kind: "answer"; answer: HelpAnswer }
  | { id: number; q: string; kind: "limited" | "off" };

/** Turns kept in view: the newest few, in memory only. */
const KEEP = 6;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export default function HelpChatPanel({
  copy,
  locale,
  open,
  siteKey = null,
  onClose,
  onReady,
}: {
  copy: HelpChatCopy;
  locale: Locale;
  open: boolean;
  /** The public Turnstile site key while the backend asks for the check; null = not asked. */
  siteKey?: string | null;
  onClose: () => void;
  onReady: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [failed, setFailed] = useState(false);
  const titleId = useId();
  const noticeId = useId();
  const panel = useRef<HTMLElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);
  const check = useRef<HTMLDivElement>(null);
  const next = useRef(0);

  const busy = turns.some((t) => t.kind === "pending");
  const last = turns.at(-1);
  // Over the limit or switched off: the field rests (the notice says why and offers a person).
  const blocked = last?.kind === "limited" || last?.kind === "off" ? last.kind : null;

  useEffect(() => onReady(), [onReady]);

  // Focus moves in on open: the field, or the close button while the field rests.
  useEffect(() => {
    if (!open) return;
    const field = input.current;
    (field && !field.disabled ? field : closeBtn.current)?.focus();
  }, [open]);

  // Escape closes, while focus is in the panel or nowhere (a field that just turned disabled).
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const at = document.activeElement;
      if (at && at !== document.body && !panel.current?.contains(at)) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // The newest turn or notice stays in view.
  // Once on mount and after each commit that brought other turns or a changed notice.
  const scrolledFor = useRef<{ turns: typeof turns; failed: boolean } | null>(null);
  useEffect(() => {
    const was = scrolledFor.current;
    if (was && Object.is(was.turns, turns) && was.failed === failed) return;
    scrolledFor.current = { turns, failed };
    const el = log.current;
    if (el) el.scrollTop = el.scrollHeight;
  });

  // Focus stays inside while the panel is open: Tab wraps at either end.
  function trap(e: KeyboardEvent<HTMLElement>) {
    if (e.key !== "Tab" || !panel.current) return;
    const items = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => el.offsetParent !== null || el === document.activeElement,
    );
    if (!items.length) return;
    const first = items[0]!;
    const end = items[items.length - 1]!;
    const at = document.activeElement;
    if (e.shiftKey && (at === first || !panel.current.contains(at))) {
      e.preventDefault();
      end.focus();
    } else if (!e.shiftKey && (at === end || !panel.current.contains(at))) {
      e.preventDefault();
      first.focus();
    }
  }

  async function send(raw: string) {
    const q = raw.trim();
    if (!q || busy || blocked) return;
    const id = ++next.current;
    // A suggestion leaves with the first question: focus moves on to the field, not to nowhere.
    if (document.activeElement?.closest(".hc-sugs")) input.current?.focus();
    setFailed(false);
    setQuestion("");
    setTurns((t) => [...t.slice(-(KEEP - 1)), { id, q, kind: "pending" }]);
    // Fail closed: while the check is asked, a question without a token is not sent.
    const token =
      siteKey && check.current
        ? await turnstileToken({ siteKey, box: check.current, locale })
        : undefined;
    const r =
      token === null ? ({ kind: "error" } as const) : await askHelp(q.slice(0, 500), locale, token);
    if (r.kind === "error") {
      // Nothing was answered: the question goes back in the field to try again.
      setTurns((t) => t.filter((x) => x.id !== id));
      setQuestion(q);
      setFailed(true);
      return;
    }
    setTurns((t) =>
      t.map((x) =>
        x.id !== id
          ? x
          : r.kind === "answer"
            ? { id, q, kind: "answer", answer: r.answer }
            : { id, q, kind: r.kind },
      ),
    );
  }

  function ask(e: FormEvent) {
    e.preventDefault();
    void send(question);
  }

  const placeholder =
    blocked === "limited"
      ? copy.limitedPlaceholder
      : blocked === "off"
        ? copy.offPlaceholder
        : turns.length
          ? copy.followUp
          : copy.placeholder;

  return (
    <section
      aria-describedby={noticeId}
      aria-labelledby={titleId}
      aria-modal="true"
      className="hc-panel"
      hidden={!open}
      ref={panel}
      role="dialog"
      onKeyDown={trap}
    >
      <header className="hc-h">
        <AiMark className="hc-mark size-5" />
        <h2 className="hc-title" id={titleId}>
          {copy.title}
        </h2>
        <Button
          isIconOnly
          aria-label={copy.close}
          ref={closeBtn}
          size="sm"
          variant="ghost"
          onPress={onClose}
        >
          <Xmark aria-hidden="true" className="size-4" />
        </Button>
      </header>

      <div aria-live="polite" aria-relevant="additions text" className="hc-b" ref={log} role="log">
        {turns.length === 0 ? (
          <>
            <p className="ld-small text-muted">{copy.intro}</p>
            <p className="ld-label text-muted">{copy.try}</p>
            <ul className="hc-sugs">
              {copy.suggestions.map((s) => (
                <li key={s}>
                  <button
                    className="ld-chip hc-chip"
                    disabled={busy}
                    type="button"
                    onClick={() => void send(s)}
                  >
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {turns.map((t) => (
          <div className="hc-turn" key={t.id}>
            <p className="hc-q">
              <span className="sr-only">{copy.youAsked}: </span>
              {t.q}
            </p>
            {t.kind === "pending" ? (
              <div className="hc-ans" key="pending">
                <span className="hc-src">
                  <AiMark working className="hc-mark size-4" />
                  {copy.thinking}
                </span>
                <span aria-hidden="true" className="hc-run">
                  <i />
                </span>
              </div>
            ) : t.kind === "answer" ? (
              <div
                className={cn(
                  "hc-ans hc-arrive",
                  t.answer.local ? "is-local" : t.answer.aiGenerated && "is-ai",
                )}
                key="answer"
              >
                {t.answer.local ? (
                  <span className="hc-src">
                    <CircleInfo aria-hidden="true" className="size-3.5 shrink-0" />
                    {copy.localLabel}
                  </span>
                ) : t.answer.aiGenerated ? (
                  <span className="hc-src">
                    <AiMark className="hc-mark size-4" />
                    {copy.aiLabel}
                  </span>
                ) : null}
                <p className="whitespace-pre-line">{t.answer.answer}</p>
                {t.answer.aiGenerated && !t.answer.local && locale !== "en" ? (
                  <span className="ld-st hc-st">
                    <CircleInfo aria-hidden="true" />
                    {copy.englishSource}
                  </span>
                ) : null}
              </div>
            ) : (
              <div className="hc-stack hc-arrive" key={t.kind}>
                <p className="hc-note warn" role="status">
                  {t.kind === "limited" ? (
                    <Clock aria-hidden="true" />
                  ) : (
                    <CirclePause aria-hidden="true" />
                  )}
                  <span>{t.kind === "limited" ? copy.limited : copy.off}</span>
                </p>
                <More className="self-start" href={copy.contact.href} track="help-chat.contact">
                  {copy.contact.label}
                </More>
              </div>
            )}
          </div>
        ))}

        {failed ? (
          <p className="hc-note bad hc-arrive" role="alert">
            <TriangleExclamation aria-hidden="true" />
            <span>{copy.error}</span>
          </p>
        ) : null}
      </div>

      {/* The Turnstile widget's box (ACA-2952): empty unless Cloudflare needs the person to act. */}
      {siteKey ? <div className="hc-check" ref={check} /> : null}

      <form className="hc-f" onSubmit={ask}>
        {/* ACA-3153: the notice line above the field, in view before the first question and named
            as the dialog's and the field's description, so a screen reader says it on opening. */}
        <p className="hc-fine" data-help-notice="" id={noticeId}>
          <CircleInfo aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span {...legalLangAttrs(locale)}>{copy.notice}</span>
        </p>
        <TextField
          className="flex flex-col gap-1.5"
          isDisabled={blocked !== null}
          maxLength={500}
          name="question"
          value={question}
          onChange={setQuestion}
        >
          <Label>{copy.label}</Label>
          <div className="flex items-center gap-2">
            <Input
              aria-describedby={noticeId}
              autoComplete="off"
              className="min-w-0 flex-1"
              placeholder={placeholder}
              ref={input}
            />
            <Button
              className="shrink-0"
              isDisabled={blocked !== null || busy || !question.trim()}
              type="submit"
              variant="primary"
            >
              {copy.send}
            </Button>
          </div>
        </TextField>
        {blocked ? null : (
          <p className="hc-fine">
            <CircleInfo aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            <span>{copy.note}</span>
          </p>
        )}
      </form>
    </section>
  );
}
