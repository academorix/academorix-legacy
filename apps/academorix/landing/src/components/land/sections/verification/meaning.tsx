/**
 * `verifyMeaning` — "What a mark tells you" (design section 7): two drawings of the product's mark
 * popover (board MarkPopovers: the title, what it means, what was checked, who confirmed it and
 * when, what it means for you) and a card for a check that lapses: families see no mark and no
 * reason, staff see no mark and why (a warning chip with its icon and words: colour is never the
 * only signal). They are pictures of a popover, not controls, so nothing here reacts to hover; the
 * row rises in once in view (kit `Stagger`).
 */
import { Check, TriangleExclamation } from "@gravity-ui/icons";

import type { VerifyMeaningSection, VerifyPopover } from "@/src/constants/marketing/content";

import { Section } from "#components/land/kit/base";
import { Stagger } from "#components/land/kit/motion";
import type { SectionProps } from "../types";
import { VerifyMark } from "./mark";
import { SamplePerson } from "./places";

/** "Confirmed by {who} on 10 Nov 2026", with the confirmer in bold. */
function By({ text, who }: { text: string; who: string }) {
  const [before, after] = text.includes("{who}") ? text.split("{who}") : [`${text} `, ""];
  return (
    <p className="vf-by">
      {before}
      <b>{who}</b>
      {after}
    </p>
  );
}

function Popover({ p }: { p: VerifyPopover }) {
  return (
    <div className="vf-pop vf-pop-static" role="group" aria-label={p.label}>
      <div className="vf-pop-h">
        <VerifyMark kind={p.kind} size={20} />
        <div className="flex min-w-0 flex-col gap-1">
          <b>{p.title}</b>
          <span className="text-muted">{p.meaning}</span>
        </div>
      </div>
      <p className="vf-label">{p.checkedLabel}</p>
      <ul className="vf-pop-list">
        {p.checked.map((c) => (
          <li key={c}>
            <Check aria-hidden="true" />
            {c}
          </li>
        ))}
      </ul>
      <By text={p.by} who={p.who} />
      <p className="vf-pop-ben">{p.benefit}</p>
    </div>
  );
}

export function VerifyMeaning({ section }: SectionProps<VerifyMeaningSection>) {
  const l = section.lapsed;
  return (
    <Section className="vf-sec" section={section}>
      <Stagger as="ul" className="vf-sees">
        {section.items.map((p) => (
          <li key={p.kind}>
            <Popover p={p} />
            <p className="vf-cap">{p.caption}</p>
          </li>
        ))}
        <li>
          <div className="vf-gone">
            <p className="vf-label">{l.label}</p>
            <div className="vf-who">
              <SamplePerson demoId="verify-lapsed-person-1" name={l.name} size={44} />
              <span className="flex min-w-0 flex-col">
                <b>{l.name}</b>
                <span className="text-muted">{l.role}</span>
              </span>
            </div>
            <p className="ld-small">{l.family}</p>
            <div className="vf-who vf-who-staff">
              <SamplePerson demoId="verify-lapsed-person-1" name={l.name} size={44} />
              <span className="flex min-w-0 flex-col items-start gap-1">
                <b>{l.name}</b>
                <span className="vf-warn">
                  <TriangleExclamation aria-hidden="true" />
                  {l.chip}
                </span>
              </span>
            </div>
            <p className="ld-small">{l.staff}</p>
          </div>
          <p className="vf-cap">{l.caption}</p>
        </li>
      </Stagger>
    </Section>
  );
}
