/**
 * The sections of `/ai` after the engine (boards LandAIPageP2 and P3): what comes out for each group
 * of people, for coaches and for the office, credits on every plan, consent and data use, the
 * questions, and the previous / next cards. Server components; every word is the document's and
 * every figure the price book's (built by the document).
 */
import { Thunderbolt, Xmark } from "@gravity-ui/icons";

import type {
  AiChecksSection,
  AiConsentSection,
  AiAllowanceSection,
  AiHeartSection,
  AiNextSection,
  AiOutputsSection,
  AiQuestionsSection,
  AiRegion,
} from "@/src/constants/marketing/content";
import { faqLd } from "@/src/functions/marketing/ld.function";

import { CountryFlag } from "../../kit/country-flag";
import { Checks, Eyebrow, More, Picto, Section, Status, Title } from "../../kit/base";
import { Faq } from "../../kit/faq";
import { Shot } from "../../kit/shot";
import { RelatedFor } from "../../util/related-products";
import { JsonLd } from "../../util/json-ld";
import type { SectionProps } from "../types";
import { TickList } from "./parts";

/* ------------------------------------------------------------------------------- heart */

/**
 * `aiHeart` — the Assistant at the heart of the console (WEB-AI, owner 19 Nov): the words, three
 * points and what it never does beside a working frame of it answering (the live screen the frames
 * layer draws from the canvas). The Beta mark follows the section's status. Server component.
 */
export function AiHeart({ section, site }: SectionProps<AiHeartSection>) {
  const id = section.anchor ?? section._key;
  const words = site.settings.land.status;
  const status = section.status && section.status !== "shipped" ? section.status : null;
  return (
    <Section head={false} id={id} tone={section.tone}>
      <div className="grid items-center gap-10 min-[1000px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] min-[1000px]:gap-16">
        <div className="flex min-w-0 flex-col items-start gap-5">
          <span className="flex flex-wrap items-center gap-3">
            {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
            {status ? <Status kind={status}>{words[status]}</Status> : null}
          </span>
          <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          <ul className="flex w-full flex-col gap-4">
            {section.points.map((p) => (
              <li key={p.title} className="flex flex-col gap-1 border-t border-separator pt-4">
                <h3 className="ld-h4">{p.title}</h3>
                <p className="ld-small text-muted">{p.body}</p>
              </li>
            ))}
          </ul>
          <p className="ld-small font-medium">{section.never}</p>
        </div>
        <div className="mx-auto w-full max-w-[640px] min-w-0">
          <Shot shot={section.shot} sizes="(max-width: 999px) 92vw, 640px" words={words} />
        </div>
      </div>
    </Section>
  );
}

/* ---------------------------------------------------------------------------- data out */

/** `aiOutputs` — one answer in its tray beside a card per group of people and what they get. */
export function AiOutputs({ section, site }: SectionProps<AiOutputsSection>) {
  return (
    <Section headSize="h1" section={section}>
      <div className="grid items-start gap-12 min-[1000px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="mx-auto w-full max-w-[480px] min-w-0">
          <Shot
            shot={section.shot}
            sizes="(max-width: 999px) 92vw, 480px"
            words={site.settings.land.status}
          />
        </div>
        <ul className="grid min-w-0 items-start gap-4 min-[640px]:grid-cols-2">
          {section.groups.map((g) => (
            <li key={g.title} className="ai-card flex flex-col gap-3">
              <span className="flex items-center gap-3">
                <Picto icon={g.icon} size="sm" />
                <h3 className="ld-h4">{g.title}</h3>
              </span>
              {g.outputs.map((o) => (
                <div key={o.title} className="flex flex-col gap-1 border-t border-separator pt-3">
                  <h4 className="ld-small font-semibold">{o.title}</h4>
                  <p className="ld-small text-muted">{o.body}</p>
                </div>
              ))}
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------------------ checks */

/** `aiChecks` — the words on the start side, the ticks on the end side. */
export function AiChecks({ section }: SectionProps<AiChecksSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} id={id} tight tone={section.tone}>
      <div className="grid items-center gap-8 min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] min-[900px]:gap-16">
        <div className="flex min-w-0 flex-col items-start gap-4">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
        </div>
        <TickList items={section.checks} />
      </div>
    </Section>
  );
}

/* ----------------------------------------------------------------------------- credits */

/** `aiAllowance` — the words and ticks beside the table of plans (credits, video hours, price). */
export function AiAllowance({ section, site }: SectionProps<AiAllowanceSection>) {
  const id = section.anchor ?? section._key;
  const words = site.settings.land.status;
  return (
    <Section head={false} id={id} tight tone={section.tone}>
      <div className="grid items-start gap-12 min-[1000px]:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
        <div className="flex min-w-0 flex-col items-start gap-5">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h2">
            {section.title}
          </Title>
          {section.lede ? <p className="ld-body text-muted">{section.lede}</p> : null}
          <Checks items={section.checks} />
          {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
        </div>
        {/* a scrolling region on a phone: a keyboard stop with a name, and an edge cue (ACA-2823) */}
        <div
          aria-labelledby={`${id}-heading`}
          className="ai-table-wrap ld-scroll-cue"
          role="region"
          tabIndex={0}
        >
          <table aria-labelledby={`${id}-heading`} className="ai-table">
            <thead>
              <tr>
                <th scope="col">
                  <span className="sr-only">{section.rowsLabel}</span>
                </th>
                {section.columns.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {section.rows.map((r) => (
                <tr key={r.label}>
                  <th scope="row">
                    <span className="flex flex-wrap items-center gap-2">
                      {r.label}
                      {r.status && r.status !== "shipped" ? (
                        <Status kind={r.status}>{words[r.status]}</Status>
                      ) : null}
                    </span>
                  </th>
                  {r.values.map((v, i) => (
                    <td key={section.columns[i] ?? i}>
                      {r.strong ? <b>{v}</b> : <span className="ld-small text-muted">{v}</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Section>
  );
}

/* ----------------------------------------------------------------------------- consent */

function Region({ r }: { r: AiRegion }) {
  return (
    <li className="ai-region">
      <CountryFlag code={r.flag.toUpperCase()} size="xs" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="ld-small font-semibold">{r.name}</span>
        <span className="ld-small text-muted">{r.body}</span>
      </span>
      {r.kind === "stored" ? (
        <Status kind="ok">{r.chip}</Status>
      ) : (
        <span className="ld-st">
          <Thunderbolt aria-hidden="true" />
          {r.chip}
        </span>
      )}
    </li>
  );
}

/**
 * `aiConsent` — consent and data use: three cards, then where each part runs (by country, with its
 * flag) beside what Academorix AI never reads, and the trust centre link.
 */
export function AiConsent({ section }: SectionProps<AiConsentSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section headSize="h1" section={section}>
      <ul className="ld-fgrid">
        {section.cards.map((c) => (
          <li key={c.title} className="ld-feat">
            <Picto icon={c.icon} size="sm" />
            <h3 className="ld-h4">{c.title}</h3>
            <p className="ld-small text-muted">{c.body}</p>
          </li>
        ))}
      </ul>
      <div className="mt-12 grid items-start gap-12 min-[900px]:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-4">
          <h3 className="ld-label text-muted" id={`${id}-where`}>
            {section.whereLabel}
          </h3>
          <ul aria-labelledby={`${id}-where`} className="flex flex-col gap-2.5">
            {section.regions.map((r) => (
              <Region key={r.flag} r={r} />
            ))}
          </ul>
          {section.whereNote ? <p className="ld-small text-muted">{section.whereNote}</p> : null}
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <h3 className="ld-label text-muted" id={`${id}-never`}>
            {section.neverLabel}
          </h3>
          <ul aria-labelledby={`${id}-never`} className="ai-never">
            {section.never.map((n) => (
              <li key={n}>
                <Xmark aria-hidden="true" className="size-4 flex-none text-danger" />
                {n}
              </li>
            ))}
          </ul>
          {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
        </div>
      </div>
    </Section>
  );
}

/* --------------------------------------------------------------------------- questions */

/** `aiQuestions` — the questions in two columns (one on a phone). */
export function AiQuestions({ section }: SectionProps<AiQuestionsSection>) {
  const half = Math.ceil(section.items.length / 2);
  return (
    <Section section={section} tight>
      <div className="grid gap-x-12 min-[900px]:grid-cols-2">
        <Faq items={section.items.slice(0, half)} />
        <Faq items={section.items.slice(half)} />
      </div>
      {section.structuredData ? <JsonLd data={faqLd(section.items)} /> : null}
    </Section>
  );
}

/** `aiNext` — the previous / next cards of "Coaching and the app", above the closing band. */
export function AiNext({ section, doc, site }: SectionProps<AiNextSection>) {
  const path = "path" in doc && typeof doc.path === "string" ? doc.path : null;
  if (!path) return null;
  return <RelatedFor id={section.anchor} locale={site.locale} path={path} />;
}
