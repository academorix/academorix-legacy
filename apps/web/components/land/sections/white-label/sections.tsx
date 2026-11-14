import { cn } from "@heroui/styles";

import type {
  WlAppsSection,
  WlLooksSection,
  WlSurface,
  WlSurfacesSection,
  WlTrySection,
} from "@/lib/marketing/content";

import { Cap, Checks, Eyebrow, More, Picto, Section, Status, Title } from "../../kit/base";
import { BrowserFrame, PhoneFrame, Stage } from "../../kit/frames";
import type { SectionProps } from "../types";
import { LooksShow } from "./looks-show";
import { MiniApp, MiniEmail, MiniInvoice, MiniSite } from "./mock";
import { TryColour } from "./try-colour";

/** `wlLooks` — words and points beside the site cycling through its three looks. */
export function WlLooks({ section }: SectionProps<WlLooksSection>) {
  const id = section.anchor ?? section._key;
  if (!section.mock.site) return null;
  return (
    <Section head={false} id={id} section={section}>
      <div className="grid items-center gap-(--ld-col-gap) min-[1000px]:grid-cols-[minmax(0,4fr)_minmax(0,7fr)]">
        <div className="flex min-w-0 flex-col items-start gap-5">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          {section.checks?.length ? <Checks items={section.checks} /> : null}
        </div>
        <LooksShow
          alt={section.alt}
          label={section.looksLabel}
          looks={section.looks}
          pause={section.pause}
          site={section.mock.site}
        />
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

/** `wlSurfaces` — the website, the app, an email and an invoice in the academy's brand. */
export function WlSurfaces({ section, site }: SectionProps<WlSurfacesSection>) {
  const { mock } = section;
  const tile = (key: WlSurface) => section.tiles.find((t) => t.key === key);
  const draw = (key: WlSurface) => {
    switch (key) {
      case "website":
        return mock.site ? (
          <BrowserFrame url={mock.site.url}>
            <MiniSite look="clean" site={mock.site} />
          </BrowserFrame>
        ) : null;
      case "app":
        return mock.app && mock.site ? (
          <Stage className="flex h-[420px] justify-center overflow-hidden pb-0! max-md:h-[380px]">
            <div className="w-full max-w-[280px]">
              <PhoneFrame>
                <MiniApp app={mock.app} locale={site.locale} site={mock.site} />
              </PhoneFrame>
            </div>
          </Stage>
        ) : null;
      case "email":
        return mock.email ? (
          <MiniEmail email={mock.email} locale={site.locale} site={mock.site} />
        ) : null;
      case "invoice":
        return mock.invoice && mock.site ? (
          <MiniInvoice className="min-h-[340px]" invoice={mock.invoice} site={mock.site} />
        ) : null;
    }
  };
  return (
    <Section headSize="h1" section={section}>
      <ul className="wl-c-aquatic grid gap-6 md:grid-cols-2">
        {(["website", "app", "email", "invoice"] as const).map((key) => {
          const t = tile(key);
          const picture = draw(key);
          if (!t || !picture) return null;
          return (
            <li key={key} className="min-w-0">
              <figure className="ld-shot h-full">
                <div aria-label={t.alt} className="flex-1" role="img">
                  {picture}
                </div>
                <Cap>{t.caption}</Cap>
              </figure>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** `wlApps` — each brand add-on as a card with its terms, then the same by plan. */
export function WlApps({ section, site }: SectionProps<WlAppsSection>) {
  const words = site.settings.land.status;
  const { table } = section;
  return (
    <Section headSize="h1" section={section}>
      <ul className="grid gap-4 sm:grid-cols-2 min-[1100px]:grid-cols-4">
        {section.items.map((item) => {
          const status = item.status && item.status !== "shipped" ? item.status : null;
          return (
            <li key={item.key} className="ld-feat">
              <span className="flex w-full items-start justify-between gap-3">
                <Picto icon={item.icon} />
                {item.available ? (
                  <Status kind="ok">{item.available}</Status>
                ) : status ? (
                  <Status kind={status}>{words[status]}</Status>
                ) : null}
              </span>
              <h3 className="ld-h3">{item.title}</h3>
              <p className="ld-small">{item.body}</p>
              <div className="mt-auto flex w-full flex-col gap-1 border-t border-separator pt-3">
                <p className="text-lg font-semibold">{item.lead}</p>
                {item.facts.map((fact) => (
                  <p key={fact} className="ld-fine">
                    {fact}
                  </p>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="mt-8 overflow-x-auto rounded-(--radius-lg) bg-surface shadow-(--surface-shadow)">
        <table className="ld-compare min-w-[640px]">
          <caption className="sr-only">{table.caption}</caption>
          <thead>
            <tr>
              <th className="ld-label! text-start! normal-case! text-muted" scope="col">
                {table.corner}
              </th>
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
                <th scope="row">{row.feature}</th>
                {row.cells.map((c, i) => (
                  <td key={i} className={cn("text-[13.5px]", c.muted && "text-muted")}>
                    {c.text}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {section.note ? <p className="ld-fine mt-4">{section.note}</p> : null}
      {section.link ? (
        <More className="mt-6" href={section.link.href}>
          {section.link.label}
        </More>
      ) : null}
    </Section>
  );
}
