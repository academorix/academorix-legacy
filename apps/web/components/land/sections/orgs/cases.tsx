/**
 * "Sample stories" (`entCases`, LandEnterpriseP2 / PhoneP3–P4): cards about the invented group and
 * an invented authority, each clearly marked "Sample", in a row that runs to the page edge and
 * scrolls sideways (snap). Wide screens add previous and next buttons (the client island
 * `cases-row.tsx`); every card has a fixed size, so nothing moves while pictures load.
 */
import { CircleCheck, Flask } from "@gravity-ui/icons";
import Image from "next/image";

import type { EntCasesSection } from "@/lib/marketing/content";

import type { SectionProps } from "../types";
import { CasesRow } from "./cases-row";
import { EntLabel, EntSec } from "./parts";

export function EntCases({ section, site }: SectionProps<EntCasesSection>) {
  const words = site.settings.land.status;
  const id = section.anchor ?? section._key;
  const headingId = `${id}-heading`;
  const cards = section.cases.map((c) => (
    <article key={c.title} className="en-case">
      <div className="en-case-pic">
        <Image
          alt={c.shot.alt}
          height={c.shot.height}
          sizes="(max-width: 767px) 300px, 388px"
          src={c.shot.src}
          width={c.shot.width}
        />
        <span className="en-case-top">
          <span className="ld-st en-sample">
            <CircleCheck aria-hidden="true" />
            {section.sample}
          </span>
          {c.status === "beta" ? (
            <span className="ld-st coming">
              <Flask aria-hidden="true" />
              {words.beta}
            </span>
          ) : null}
        </span>
      </div>
      <div className="en-case-b">
        <p className="en-case-k">{c.kicker}</p>
        <h3>{c.title}</h3>
        <p>{c.body}</p>
      </div>
    </article>
  ));
  return (
    <EntSec className="en-cases-sec" id={id} labelledBy={headingId}>
      <CasesRow
        head={
          <div className="en-head">
            <EntLabel label={section.label} />
            <h2 className="ld-h2" id={headingId}>
              {section.title}
            </h2>
          </div>
        }
        listLabel={section.listLabel}
        next={section.next}
        previous={section.previous}
      >
        {cards}
      </CasesRow>
    </EntSec>
  );
}
