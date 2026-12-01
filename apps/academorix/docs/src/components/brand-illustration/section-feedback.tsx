"use client";

import { ArrowRight, ThumbsDown, ThumbsUp } from "@gravity-ui/icons";
import { useId, useState } from "react";

import { CHROME } from "@/src/functions/chrome-copy";
import { NOTE_MAX, sendFeedback } from "@/src/functions/feedback-client";
import type { Lang } from "@/src/functions/i18n.function";

type Step = "ask" | "note" | "sending" | "thanks" | "failed";
/** Why the note is open: a No, or "Report an issue". */
type Reason = "no" | "report";

/**
 * "Was this section helpful? · Yes · No · Report an issue" under a reference section (ACA-2690;
 * Help Centre style v2 API page, HelpV2ApiEndpoint; CTO 29 Nov "on reference sections using the
 * same no-cookie widget"). The page's author names the section
 * (`<SectionFeedback section="responses" />`), so the id is a short slug the store checks. A Yes is sent at once; a No or "Report an issue"
 * opens the optional note with the same warning as the page widget, sent with Send. It goes to the
 * same store (lib/feedback-client.ts → lib/feedback.mjs): the page, its language, the section, yes
 * or no and the note, nothing about the reader. Nothing is kept in the browser: React state only,
 * so a reload asks again.
 */
export function SectionFeedback({
  lang,
  page,
  section,
}: {
  lang: Lang;
  page: string;
  section: string;
}) {
  const words = CHROME[lang].feedback;
  const own = CHROME[lang].sectionFeedback;
  const id = useId();
  const [step, setStep] = useState<Step>("ask");
  const [helpful, setHelpful] = useState<boolean | null>(null);
  const [reason, setReason] = useState<Reason>("no");
  const [note, setNote] = useState("");

  const send = async (answer: boolean, text: string) => {
    setStep("sending");
    const ok = await sendFeedback({ page, lang, helpful: answer, note: text, section });
    setStep(ok ? "thanks" : "failed");
  };
  const choose = (answer: boolean) => {
    setHelpful(answer);
    if (answer) void send(true, "");
    else {
      setReason("no");
      setStep("note");
    }
  };
  const report = () => {
    setHelpful(false);
    setReason("report");
    setStep("note");
  };

  if (step === "thanks") {
    return (
      <section aria-labelledby={`${id}-q`} className="help-sfb not-prose" data-step="thanks">
        <p className="help-sfb-q" id={`${id}-q`} role="status">
          {words.thanks}
        </p>
      </section>
    );
  }

  const busy = step === "sending";
  return (
    <section aria-labelledby={`${id}-q`} className="help-sfb not-prose" data-step={step}>
      <div className="help-sfb-row">
        <p className="help-sfb-q" id={`${id}-q`}>
          {own.question}
        </p>
        <button
          aria-pressed={helpful === true}
          className="help-fb-answer help-sfb-answer"
          disabled={busy}
          type="button"
          onClick={() => choose(true)}
        >
          <ThumbsUp aria-hidden className="help-ic" />
          {words.yes}
        </button>
        <button
          aria-pressed={helpful === false && reason === "no"}
          className="help-fb-answer help-sfb-answer"
          disabled={busy}
          type="button"
          onClick={() => choose(false)}
        >
          <ThumbsDown aria-hidden className="help-ic" />
          {words.no}
        </button>
        <button
          aria-expanded={helpful === false && reason === "report"}
          className="help-sfb-report"
          disabled={busy}
          type="button"
          onClick={report}
        >
          {own.report}
          <ArrowRight aria-hidden className="help-ic rtl:-scale-x-100" />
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
            {reason === "report" ? own.reportLabel : words.noteLabel}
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
      ) : null}
      {step === "failed" ? (
        <p className="help-fb-failed" role="alert">
          {words.failed}
        </p>
      ) : null}
    </section>
  );
}
