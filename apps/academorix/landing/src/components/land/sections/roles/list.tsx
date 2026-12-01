import type { RoleListSection } from "@/src/constants/marketing/content";

import { Checks, Eyebrow, Section, Title } from "#components/land/kit/base";
import type { SectionProps } from "../types";
import { withFacts } from "./facts";

/**
 * `roleList` — a short statement with its points in a card beside it ("On your phone" on the role
 * pages, "Getting started" on the organisation pages): eyebrow, title and a sentence on the
 * reading-start side, the points with their slashes in a surface card on the other.
 */
export function RoleList({ section }: SectionProps<RoleListSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} section={section} tight>
      <div className="ld-frow items-center!">
        <div className="ld-ftext">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          {section.title ? (
            <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
              {section.title}
            </Title>
          ) : null}
          <p className="ld-body text-muted">{withFacts(section.body)}</p>
        </div>
        <div className="ro-sheet">
          <Checks items={section.points.map(withFacts)} />
        </div>
      </div>
    </Section>
  );
}
