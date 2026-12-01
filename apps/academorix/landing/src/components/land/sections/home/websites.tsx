import { cn } from "@heroui/styles";

import type { HomeWebsitesSection } from "@/src/constants/marketing/content";

import { Cap, Eyebrow, More, Section, Status, Title } from "../../kit/base";
import { MotionRuntime } from "../../kit/motion";
import type { SectionProps } from "../types";
import { foldWords } from "./fold-words";
import { PhoneFold } from "./phone-fold";
import { AcademyFrame } from "./websites-client";

/**
 * `homeWebsites` — "Academy websites" (board LandHomeV3P4): the words on the end side, an academy's
 * own site in a browser frame on the start side. The frame changes academy every 4 s across three
 * invented academies (a client island: crest, colours, hero ground, button colour and address change
 * together); three changes, then it rests on the first; it stops on hover and focus. The Coming chip
 * is in the list of words, never in the frame's toolbar.
 *
 * On a phone the frame comes first, then the title and the body's first two lines, the checks behind
 * a "More" tap (ACA-2364, `PhoneFold` and `.home-pfirst`, styles/land/phone/home-fold.css).
 */
export function HomeWebsites({ section, site }: SectionProps<HomeWebsitesSection>) {
  const id = section.anchor ?? section._key;
  const words = site.settings.land.status;
  return (
    <Section head={false} id={id} tone={section.tone} tight>
      <MotionRuntime />
      <div className={cn("ld-frow flip home-pfirst")}>
        <div className="ld-ftext">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
            {section.title ?? ""}
          </Title>
          <PhoneFold
            describedBy={`${id}-heading`}
            lead={section.body ? <p className="ld-body text-muted">{section.body}</p> : null}
            {...foldWords(site)}
          >
            {section.checks?.length ? (
              <ul className="ld-checks">
                {section.checks.map((c) => (
                  <li key={c.text}>
                    <span className="inline-flex flex-wrap items-center gap-2">
                      {c.text}
                      {c.status === "coming" || c.status === "beta" ? (
                        <Status kind={c.status}>{words[c.status]}</Status>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </PhoneFold>
          {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
        </div>
        <figure className="ld-shot h3w-fig">
          <AcademyFrame academies={section.academies} alt={section.alt} words={section.words} />
          {section.caption ? <Cap>{section.caption}</Cap> : null}
        </figure>
      </div>
    </Section>
  );
}
