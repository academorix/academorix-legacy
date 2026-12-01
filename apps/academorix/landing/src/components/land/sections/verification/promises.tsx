/**
 * `verifyPromises` — the three statements that are always true (design section 5): "A mark never
 * shows a document", "A mark never grants rights", "A mark goes off when a check fails". The words
 * are the live `trustSays` block's, unchanged in every language; only the drawing is new: three
 * equal cards on the Night ground, each with its icon (a document and a key, each struck through with
 * one lime line, and a switch turned off) and one lime slash as the only accent. They rise in once in view
 * (kit `Stagger`); the icons never move, so motion never carries the meaning.
 */
import { FileText, Key, ToggleOff } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { VerifyPromisesSection } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { Stagger } from "#components/land/kit/motion";
import type { SectionProps } from "../types";

type Kind = VerifyPromisesSection["items"][number]["kind"];

/** Each promise's icon; `struck` draws the lime slash across it (a document, a key: never). */
const GLYPH: Record<Kind, { Icon: typeof FileText; struck: boolean }> = {
  document: { Icon: FileText, struck: true },
  rights: { Icon: Key, struck: true },
  off: { Icon: ToggleOff, struck: false },
};

function Glyph({ kind }: { kind: Kind }) {
  const { Icon, struck } = GLYPH[kind];
  return (
    <span aria-hidden="true" className={cn("vf-pg", struck && "is-struck")}>
      <Icon />
    </span>
  );
}

export function VerifyPromises({ section }: SectionProps<VerifyPromisesSection>) {
  return (
    <Section className="vf-sec" headSize="h3" section={section}>
      <Stagger as="ul" className="vf-promises">
        {section.items.map((p) => (
          <li key={p.kind} className="vf-promise dark">
            <Glyph kind={p.kind} />
            <h3 className="vf-promise-t">{p.title}</h3>
            <p>{p.body}</p>
          </li>
        ))}
      </Stagger>
    </Section>
  );
}
