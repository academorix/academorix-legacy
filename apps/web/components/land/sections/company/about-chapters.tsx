/**
 * `aboutChapters` — the About story's chapters (ACA-2336): one per seat at the academy, in story
 * order. Each chapter is an article with its own anchor: the segment beside its icon, a "The pain"
 * chip (an icon and the word) and the pain as the chapter's heading in display type, its body,
 * then "What we built" as ticks and the link to that role's page, then the proof: where the answer
 * shows in the product, as a sample screen. From 1100 px the chapters' rail stays beside them.
 *
 * Server component; every word is content.
 */
import { CircleCheck, TriangleExclamation } from "@gravity-ui/icons";

import type { AboutChaptersSection } from "@/lib/marketing/content";

import { Cap, Checks, More, Section } from "../../kit/base";
import { Stage } from "../../kit/frames";
import type { SectionProps } from "../types";
import { ChapterRail } from "./chapter-rail";
import { CompanyIcon } from "./parts";

type Chapter = AboutChaptersSection["items"][number];

function ProofSlot({ chapter }: { chapter: Chapter }) {
  return (
    <figure className="co-ab-proof">
      <Stage className="co-ab-stage">
        <span className="ld-small text-muted" role="img" aria-label={chapter.proof.alt}>
          {chapter.proof.caption}
        </span>
      </Stage>
      <Cap>{chapter.proof.caption}</Cap>
    </figure>
  );
}

export function AboutChapters({ section }: SectionProps<AboutChaptersSection>) {
  return (
    <Section headSize="h1" section={section} tone={section.tone ?? "muted"}>
      <div className="co-ab-chapters">
        <ChapterRail
          items={section.items.map((c) => ({ anchor: c.anchor, label: c.segment }))}
          label={section.railLabel}
        />
        <div className="min-w-0">
          {section.items.map((c, n) => (
            <article
              key={c.anchor}
              aria-labelledby={`${c.anchor}-heading`}
              className="co-ab-chapter"
              id={c.anchor}
            >
              <p className="co-ab-who">
                <span aria-hidden="true" className="co-ab-num" data-ld-nocount="">
                  {String(n + 1).padStart(2, "0")}
                </span>
                {c.icon ? (
                  <span aria-hidden="true" className="co-ab-ic">
                    <CompanyIcon name={c.icon} />
                  </span>
                ) : null}
                <span className="ld-h3">{c.segment}</span>
              </p>
              <div className="co-ab-body">
                <div className="co-ab-words">
                  <div className="flex flex-col items-start gap-2.5">
                    <span className="co-ab-tag pain">
                      <TriangleExclamation aria-hidden="true" />
                      {section.painLabel}
                    </span>
                    <h3 className="ld-h2 co-ab-pain" id={`${c.anchor}-heading`}>
                      {c.pain}
                    </h3>
                    <p className="ld-small text-muted">{c.painBody}</p>
                  </div>
                  <div className="flex flex-col items-start gap-3">
                    <span className="co-ab-tag built">
                      <CircleCheck aria-hidden="true" />
                      {section.builtLabel}
                    </span>
                    <Checks items={c.built} />
                    {c.link ? <More href={c.link.href}>{c.link.label}</More> : null}
                  </div>
                </div>
                <ProofSlot chapter={c} />
              </div>
            </article>
          ))}
        </div>
      </div>
    </Section>
  );
}
