import { ChainOfThought } from "@heroui-pro/react/chain-of-thought";
import { PromptSuggestion } from "@heroui-pro/react/prompt-suggestion";
import type { ReactNode } from "react";

/*
 * The AI tab's Pro parts that only the tab draws: the starting-point chips (PromptSuggestion) and
 * the steps (ChainOfThought). studio-ai-panel.tsx loads this module lazily, so the board editor
 * opens without them (budget audit A3). The panel itself stays in the editor's chunk and hands the
 * marks in (the AI mark, the tick), so this chunk holds the two Pro parts only and the modules the
 * panel shares with the rest of the console keep their chunks.
 */

export interface AiSuggestionsProps {
  label: string;
  /** Already translated, one tap fills the box (never sends). */
  items: readonly { key: string; text: string }[];
  /** The AI mark before each starting point. */
  mark: ReactNode;
  onPick(text: string): void;
}

/** Starting points for "Ask" on a field board (AssistantStudio). */
export function AiSuggestions({ label, items, mark, onPick }: AiSuggestionsProps) {
  return (
    <PromptSuggestion aria-label={label}>
      <PromptSuggestion.Items className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <PromptSuggestion.Item
            key={item.key}
            className="w-auto"
            showEndIcon={false}
            onPress={() => onPick(item.text)}
          >
            <span className="inline-flex items-center gap-1.5">
              {mark}
              <span className="type-small">{item.text}</span>
            </span>
          </PromptSuggestion.Item>
        ))}
      </PromptSuggestion.Items>
    </PromptSuggestion>
  );
}

export interface AiStepsProps {
  label: string;
  streaming: boolean;
  /** "Thinking" while it works, "Worked for 6s" after. */
  trigger: string;
  /** Already translated. */
  steps: readonly { key: string; label: string; done: boolean }[];
  doneWord: string;
  workingWord: string;
  /** The tick on a done step, and the working AI mark on the others. */
  doneMark: ReactNode;
  workingMark: ReactNode;
}

/** What the AI did, step by step (a done step carries a tick and the word, never colour alone). */
export function AiSteps({
  label,
  streaming,
  trigger,
  steps,
  doneWord,
  workingWord,
  doneMark,
  workingMark,
}: AiStepsProps) {
  return (
    <ChainOfThought aria-label={label} isStreaming={streaming}>
      <ChainOfThought.Trigger className="type-small text-muted">{trigger}</ChainOfThought.Trigger>
      <ChainOfThought.Content>
        <ChainOfThought.Steps>
          {steps.map((s) => (
            <ChainOfThought.Step key={s.key} label={s.label}>
              <span className="type-caption flex items-center gap-1 text-muted">
                {s.done ? doneMark : workingMark}
                {s.done ? doneWord : workingWord}
              </span>
            </ChainOfThought.Step>
          ))}
        </ChainOfThought.Steps>
      </ChainOfThought.Content>
    </ChainOfThought>
  );
}
