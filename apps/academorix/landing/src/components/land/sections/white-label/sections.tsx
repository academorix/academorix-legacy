/**
 * The other sections of `/white-label` (board LandWhiteLabelP1 to P3, canvas v43): the brand kit,
 * the colour preview (LandWhiteLabelMotionP2, its settled state), what white label takes away,
 * the brand add-ons by plan and the previous / next cards.
 */
import { Check, Eye, Minus } from "@gravity-ui/icons";

import type {
  WlAppsSection,
  WlCell,
  WlKitSection,
  WlNextSection,
  WlRemoveSection,
  WlTrySection,
} from "@/src/constants/marketing/content";

import { Eyebrow, More, Section, Status, Title } from "../../kit/base";
import { RelatedFor } from "../../util/related-products";
import type { SectionProps } from "../types";
import { TryColour } from "./try-colour";

/** `wlKit` — the head on the start side, the brand kit's points (ticked) on the end side. */
export function WlKit({ section }: SectionProps<WlKitSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section head={false} id={id} section={section} tight>
      <div className="wl-kit">
        <div className="flex min-w-0 flex-col items-start gap-4">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark}>
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead">{section.lede}</p> : null}
        </div>
        <ul className="wl-kit-list">
          {section.items.map((item) => (
            <li key={item}>
              <Check aria-hidden="true" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

/** `wlTry` — the colour picker with its contrast check beside the site in that colour. */
export function WlTry({ section }: SectionProps<WlTrySection>) {
  if (!section.mock.site) return null;
  return (
    <Section headSize="h1" section={section}>
      <TryColour
        alt={section.alt}
        caption={section.caption}
        check={section.check}
        colours={section.colours}
        initial={section.initial}
        legend={section.legend}
        note={section.note}
        site={section.mock.site}
      />
    </Section>
  );
}

/** `wlRemove` — what white label takes away: words and price beside the places, plan by plan. */
export function WlRemove({ section, site }: SectionProps<WlRemoveSection>) {
  const id = section.anchor ?? section._key;
  const words = site.settings.land.status;
  const status = section.status && section.status !== "shipped" ? section.status : null;
  const { table } = section;
  return (
    <Section head={false} id={id} section={section}>
      <div className="wl-remove">
        <div className="flex min-w-0 flex-col items-start gap-4">
          <p className="flex flex-wrap items-center gap-3">
            {section.eyebrow ? <span className="ld-eyebrow">{section.eyebrow}</span> : null}
            {status ? <Status kind={status}>{words[status]}</Status> : null}
          </p>
          <Title id={`${id}-heading`} mark={section.titleMark}>
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          {section.price ? <p className="ld-body">{section.price}</p> : null}
        </div>
        {/* a scrolling region on a phone: a keyboard stop with a name, and an edge cue (ACA-2823) */}
        <div
          aria-label={table.caption}
          className="ld-scroll-x ld-scroll-cue is-ground min-w-0 overflow-x-auto"
          role="region"
          tabIndex={0}
        >
          <table className="ld-compare wl-remove-t">
            <caption className="sr-only">{table.caption}</caption>
            <thead>
              <tr>
                <th className="wl-corner" scope="col">
                  {table.corner}
                </th>
                <th scope="col">{table.every}</th>
                <th scope="col">{table.with}</th>
              </tr>
            </thead>
            <tbody>
              {table.rows.map((place) => (
                <tr key={place}>
                  <th scope="row">{place}</th>
                  <td>
                    <span className="ld-no">
                      <Eye aria-hidden="true" />
                      {table.everyCell}
                    </span>
                  </td>
                  <td>
                    <span className="ld-yes">
                      <Check aria-hidden="true" />
                      {table.withCell}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </Section>
  );
}

/** One cell of the plans table: its answer in words, the icon only repeats it. */
function PlanCell({ cell }: { cell: WlCell }) {
  if (cell.kind === "yes")
    return (
      <span className="ld-yes">
        <Check aria-hidden="true" />
        {cell.text}
      </span>
    );
  if (cell.kind === "no")
    return (
      <span className="ld-no">
        <Minus aria-hidden="true" />
        {cell.text}
      </span>
    );
  return <span className="tabular-nums">{cell.text}</span>;
}

/** `wlApps` — the brand add-ons by plan, with "See every add-on" at the end of the head. */
export function WlApps({ section, site }: SectionProps<WlAppsSection>) {
  const words = site.settings.land.status;
  const { table } = section;
  return (
    <Section
      headAside={
        section.link ? <More href={section.link.href}>{section.link.label}</More> : undefined
      }
      section={section}
    >
      {/* a scrolling region on a phone: a keyboard stop with a name, and an edge cue (ACA-2823) */}
      <div
        aria-label={table.caption}
        className="ld-scroll-x ld-scroll-cue is-ground min-w-0 overflow-x-auto"
        role="region"
        tabIndex={0}
      >
        <table className="ld-compare wl-plans-t">
          <caption className="sr-only">{table.caption}</caption>
          <thead>
            <tr>
              <td />
              {table.columns.map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.feature}>
                <th scope="row">
                  <span className="inline-flex flex-wrap items-center gap-2">
                    {row.feature}
                    {row.status && row.status !== "shipped" ? (
                      <Status kind={row.status}>{words[row.status]}</Status>
                    ) : null}
                  </span>
                </th>
                {row.cells.map((c, i) => (
                  <td key={table.columns[i] ?? i}>
                    <PlanCell cell={c} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {section.note ? <p className="ld-fine mt-6">{section.note}</p> : null}
    </Section>
  );
}

/** `wlNext` — the previous / next cards of "Platform and scale", above the closing band. */
export function WlNext({ section, doc, site }: SectionProps<WlNextSection>) {
  const path = "path" in doc && typeof doc.path === "string" ? doc.path : null;
  if (!path) return null;
  return <RelatedFor id={section.anchor} locale={site.locale} path={path} />;
}
