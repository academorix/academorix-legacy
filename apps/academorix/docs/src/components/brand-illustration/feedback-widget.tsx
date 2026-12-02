"use client";

import { ThumbsDown, ThumbsUp } from "@gravity-ui/icons";
import { useId, useState } from "react";

import { CHROME } from "@/src/functions/chrome-copy";
import { NOTE_MAX, sendFeedback } from "@/src/functions/feedback-client";
import type { Lang } from "@/src/functions/i18n.function";

type Step = "ask" | "note" | "sending" | "thanks" | "failed";

/**
 * "Was this page helpful?" (ACA-2690; Help canvas v3 article rail `.hp-fb`, HelpStates §5): asked,
 * then on a No the optional note with its warning, then thanks. A Yes is sent at once; a No is sent
 * with Send, note or not. The answer goes to the no-cookie store (lib/feedback-client.ts →
 * lib/feedback.mjs): the page, its language, yes or no and the note, nothing about the reader. The
 * widget keeps nothing: no cookie, no localStorage or sessionStorage, no id. Its state is React
 * state only, so a reload asks again.
 */
export function FeedbackWidget({ lang, page }: { lang: Lang; page: string }) {
  const words = CHROME[lang].feedback;
  const id = useId();
  const [step, setStep] = useState<Step>("ask");
  const [helpful, setHelpful] = useState<boolean | null>(null);
  const [note, setNote] = useState("");

  const send = async (answer: boolean, text: string) => {
    setStep("sending");
    const ok = await sendFeedback({ page, lang, helpful: answer, note: text });
    setStep(ok ? "thanks" : "failed");
  };
  const choose = (answer: boolean) => {
    setHelpful(answer);
    if (answer) void send(true, "");
    else setStep("note");
  };

  if (step === "thanks") {
    return (
      <section aria-labelledby={`${id}-q`} className="help-fb" data-step="thanks">
        <p className="help-fb-thanks" id={`${id}-q`} role="status">
          {words.thanks}
        </p>
        <p className="help-fb-small">{words.thanksBody}</p>
      </section>
    );
  }

  const busy = step === "sending";
  return (
    <section aria-labelledby={`${id}-q`} className="help-fb" data-step={step}>
      <p className="help-fb-q" id={`${id}-q`}>
        {words.question}
      </p>
      <div className="help-fb-row">
        <button
          aria-pressed={helpful === true}
          className="help-fb-answer"
          disabled={busy}
          type="button"
          onClick={() => choose(true)}
        >
          <ThumbsUp aria-hidden className="help-ic" />
          {words.yes}
        </button>
        <button
          aria-pressed={helpful === false}
          className="help-fb-answer"
          disabled={busy}
          type="button"
          onClick={() => choose(false)}
        >
          <ThumbsDown aria-hidden className="help-ic" />
          {words.no}
        </button>
      </div>
      {helpful === false ? (
        <form
          className="help-fb-form"
          onSubmit={(e) => {
            e.preventDefault();
            void send(false, note);
          }}
        >
          <label className="help-fb-label">
            {words.noteLabel}
            <textarea
              autoComplete="off"
              className="help-fb-note"
              maxLength={NOTE_MAX}
              name="note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <div className="help-fb-row">
            <button className="help-fb-send" disabled={busy} type="submit">
              {busy ? words.sending : words.send}
            </button>
            <p className="help-fb-small">{words.noteWarning}</p>
          </div>
        </form>
      ) : (
        <p className="help-fb-small">{words.privacy}</p>
      )}
      {step === "failed" ? (
        <p className="help-fb-failed" role="alert">
          {words.failed}
        </p>
      ) : null}
    </section>
  );
}
