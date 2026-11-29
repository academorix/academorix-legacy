import { CircleInfo } from "@gravity-ui/icons";
import type { ReactNode } from "react";

import { CHROME } from "@/lib/chrome-copy";
import type { Lang } from "@/lib/i18n";

import { AiMark } from "./ai-mark";
import { CopyButton } from "./copy-button";

/**
 * The Agent hand-off (MDX `<AgentHandoff>`; Help canvas v3 `.hp-handoff`, CTO docs bar 29 Nov): a
 * question the reader copies and asks the Assistant in the app, with one line on what the Assistant
 * can't do. The page writes the words (the lede as children, `prompt`, `note`); the part draws them
 * and the Copy button. A prompt only names what the Assistant really reads (the CTO's example asks
 * about missed sessions; there is no register tool, so a prompt never asks it to take one).
 */
export function AgentHandoff({
  lang,
  prompt,
  note,
  children,
}: {
  lang: Lang;
  prompt: string;
  note?: string;
  children?: ReactNode;
}) {
  const words = CHROME[lang].handoff;
  return (
    <aside aria-label={words.title} className="help-handoff not-prose">
      <p className="help-handoff-title">
        <AiMark />
        {words.title}
      </p>
      {children ? <div className="help-handoff-lede">{children}</div> : null}
      <p className="help-prompt">
        {prompt}
        <CopyButton
          copied={words.copied}
          failed={CHROME[lang].rail.copyFailed}
          label={words.copy}
          value={prompt}
          variant="icon"
        />
      </p>
      {note ? (
        <p className="help-handoff-note">
          <CircleInfo aria-hidden className="help-ic" />
          {note}
        </p>
      ) : null}
    </aside>
  );
}
