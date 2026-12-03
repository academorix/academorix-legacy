/**
 * The trust centre's sections (`/trust`), drawn from the LandSecurity boards (the hero is in
 * `heroes.tsx`): the security practices, data residency with its map and list, who can see what,
 * the sub-processors, the certification roadmap, the DPA request and responsible disclosure. Server
 * components; the map (`residency-map.tsx`) and the DPA form (`dpa-form.tsx`) are the client islands.
 */
import { ChevronDown, Clock, Envelope } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type {
  CertRoadmapSection,
  DataResidencySection,
  DisclosureSection,
  DpaRequestSection,
  SubProcessorsSection,
  TrustAccessSection,
  TrustPracticesSection,
} from "@/src/constants/marketing/content";

import { Icon } from "../../brand/icon";
import { Checks, Eyebrow, More, Picto, Section, Title } from "../../kit/base";
import { Stagger } from "../../kit/motion";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { DpaForm } from "./dpa-form";
import { legalLangAttrs } from "@/src/constants/marketing/content/legal-text.constant";
import { CountryFlag as Flag, isCountryCode as isFlagCode } from "../../kit/country-flag";
import {
  RESIDENCY_WORDS_EN,
  residencyWordsFor,
} from "@/src/constants/marketing/regions/residency-words.constant";
import { getResidencyView } from "@/src/functions/marketing/residency-status.function";
import { STATUS_URL } from "@/src/functions/marketing/site.function";
import { PlaceChip } from "./place-chip";
import { resolvePlaces, resolveRegionDisplay, resolveResidencyFallback } from "./places";
import { ResidencyMap } from "./residency-map";
import { Where } from "./where";

/** Eyebrow, title and lede of a band whose head sits beside its content. */
function SideHead({
  id,
  eyebrow,
  title,
  mark,
  lede,
}: {
  id: string;
  eyebrow?: string;
  title?: string;
  mark?: string;
  lede?: string;
}) {
  return (
    <>
      {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
      {title ? (
        <Title id={`${id}-heading`} mark={mark}>
          {title}
        </Title>
      ) : null}
      {lede ? <p className="ld-lead text-muted">{lede}</p> : null}
    </>
  );
}

/* ------------------------------------------------------------------------------- practices */

/**
 * `trustPractices` (ACA-2317) — the security practices as a ledger: the head on the start side
 * (sticky from 1000 px), the practices in two columns of hairline rows on the end side, each with a
 * picto tile that carries the lime lean. The rows rise once, 60 ms apart, at the kit's in-view rule
 * (`Stagger`); without the script and under reduced motion they are simply there. Same words.
 */
export function TrustPractices({ section }: SectionProps<TrustPracticesSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section ownHead head={false} section={section}>
      <div className="tr-pr">
        <div className="tr-pr-head">
          <SideHead
            eyebrow={section.eyebrow}
            id={id}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
        </div>
        <Stagger as="ul" className="tr-pr-list">
          {section.items.map((it) => (
            <li key={it.title}>
              <Picto className="tr-pr-tile" icon={it.icon} />
              <h3 className="tr-pr-t">{it.title}</h3>
              <p className="tr-pr-b">{it.body}</p>
            </li>
          ))}
        </Stagger>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------------------- residency */

/**
 * `dataResidency` — where data is stored: the claims, the map, every place as a list. Where data is
 * served from now is read at request time (ACA-3137 wave h3, `getResidencyView`, ISR five minutes):
 * while the API names a running interim entry the owner's region display sits above the map (the
 * running EU region Active (temporary), the UAE, Bahrain and Saudi Arabia Paused due to current
 * circumstances); when the API can't be reached the always-true fallback words stand there instead and
 * no Gulf region is shown as where data is.
 */
export async function DataResidency({ section, site }: SectionProps<DataResidencySection>) {
  const id = section.anchor ?? section._key;
  const listId = `${id}-place`;
  const map = section.map;
  const residency = await getResidencyView();
  const words = { residency, words: residencyWordsFor(site.locale), english: RESIDENCY_WORDS_EN };
  const places = map ? resolvePlaces(map, words) : [];
  const display = resolveRegionDisplay(words);
  const fallback = resolveResidencyFallback(words);
  // While interim the map's "stored" legend names the running place; unknown, the fallback line (never Doha).
  const stored = display ? display.rows[0]!.label : fallback?.line;
  const shownMap = map && stored ? { ...map, legend: { ...map.legend, stored } } : map;
  return (
    <Section bare head={false} id={id} labelledBy={`${id}-heading`} tone={section.tone ?? "night"}>
      <div className="mb-10 grid items-end gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div className="flex min-w-0 flex-col items-start gap-4">
          <SideHead
            eyebrow={section.eyebrow}
            id={id}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
        </div>
        <ul className="ld-checks">
          {section.points.map((p) => (
            <li key={p.title}>
              <span>
                <b className="font-semibold">{p.title}</b> {p.body}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {fallback ? (
        <div className="mb-10 flex flex-col gap-4">
          <h3 className="ld-h3" id={`${id}-regions-title`}>
            {fallback.title}
          </h3>
          <p className="ld-lead text-muted">{fallback.line}</p>
          <More href={STATUS_URL}>{fallback.status}</More>
        </div>
      ) : null}

      {display ? (
        <div className="mb-10 flex flex-col gap-4">
          <h3 className="ld-h3" id={`${id}-regions-title`}>
            {display.title}
          </h3>
          <ul aria-labelledby={`${id}-regions-title`} className="tm-list">
            {display.rows.map((r) => (
              <li key={r.key} className="ld-feat">
                <span className="flex w-full flex-wrap items-center gap-2">
                  {r.flag && isFlagCode(r.flag) ? <Flag code={r.flag} /> : null}
                  <span className="ld-h4 flex-1">{r.label}</span>
                  <PlaceChip kind={r.status === "active" ? "stored" : "future"}>
                    {r.statusText}
                  </PlaceChip>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {map ? (
        <>
          <ResidencyMap
            listId={listId}
            map={shownMap ?? map}
            places={places}
            stores={section.stores}
          />
          <div className="mt-16 flex flex-col gap-5 max-md:mt-10">
            <h3 className="ld-h3" id={`${listId}-title`}>
              {map.listTitle}
            </h3>
            <ul aria-labelledby={`${listId}-title`} className="tm-list">
              {places.map((p) => (
                <li key={p.key} className="ld-feat">
                  <span className="flex w-full items-center gap-2">
                    {p.flag ? <Flag code={p.flag} /> : <Icon name="console" />}
                    <span className="ld-h4 flex-1">{p.name}</span>
                    {p.chip ? <PlaceChip kind={p.kind}>{p.chip}</PlaceChip> : null}
                  </span>
                  <span className="ld-fine text-muted">
                    <Where code={p.code} text={p.listWhere ?? p.where} />
                  </span>
                  <Checks items={p.listPoints ?? p.points} />
                </li>
              ))}
            </ul>
            <ul aria-labelledby={`${listId}-title`} className="tm-acc">
              {places.map((p, i) => (
                <li key={p.key}>
                  <details id={`${listId}-${p.key}`} open={i === 0}>
                    {/* states: hover, pressed and focus-visible in src/styles/land/trust.css (.tm-acc summary) */}
                    <summary>
                      {p.flag ? <Flag code={p.flag} /> : <Icon name="console" />}
                      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-2 gap-y-1">
                        <span>{p.name}</span>
                        {p.chip ? <PlaceChip kind={p.kind}>{p.chip}</PlaceChip> : null}
                      </span>
                      <ChevronDown aria-hidden="true" className="tm-chev" />
                    </summary>
                    <div className="tm-accb">
                      <span className="ld-fine text-muted">
                        <Where code={p.code} text={p.listWhere ?? p.where} />
                      </span>
                      <Checks items={p.listPoints ?? p.points} />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
            {map.more.length || map.link ? (
              <div className="tm-more">
                {map.more.map((m) => (
                  <p key={m.lead} className="flex items-start gap-2">
                    <span className="mt-0.5 flex text-muted [&_svg]:size-4">
                      {m.icon ? <Icon name={m.icon} /> : null}
                    </span>
                    <span>
                      <b>{m.lead}</b> {m.text}
                    </span>
                  </p>
                ))}
                {map.link ? <More href={map.link.href}>{map.link.label}</More> : null}
              </div>
            ) : null}
          </div>
        </>
      ) : (
        <>
          <ul className="flex flex-wrap gap-1.5">
            {section.stores.map((s) => (
              <li key={s} className="ld-chip">
                {s}
              </li>
            ))}
          </ul>
          {/* Without the map, the note says what the map's lines say about sub-processors. */}
          <p className="ld-fine mt-4 text-muted">{section.note}</p>
        </>
      )}
    </Section>
  );
}

/* ---------------------------------------------------------------------------------- access */

/** `trustAccess` — who can see what: rows of words beside a shot, alternating. */
export function TrustAccess({ section, site }: SectionProps<TrustAccessSection>) {
  return (
    <Section section={section}>
      <div className="flex flex-col gap-(--ld-sec)">
        {section.rows.map((r, i) => (
          <div key={r.title} className={cn("ld-frow", i % 2 === 1 && "flip")}>
            <div className="ld-ftext">
              {r.eyebrow ? <Eyebrow>{r.eyebrow}</Eyebrow> : null}
              <h3 className="ld-h2">{r.title}</h3>
              <p className="ld-body text-muted">{r.body}</p>
              {r.checks?.length ? <Checks items={r.checks} /> : null}
            </div>
            {r.shot ? (
              <div className="flex min-w-0 justify-center">
                <Shot
                  className={cn(
                    "w-full",
                    r.shot.height / r.shot.width > 0.75 ? "max-w-[608px]" : "max-w-[663px]",
                  )}
                  shot={r.shot}
                  sizes="(max-width: 899px) 92vw, 663px"
                  words={site.settings.land.status}
                />
              </div>
            ) : null}
          </div>
        ))}
      </div>
    </Section>
  );
}

/* -------------------------------------------------------------------------- sub-processors */

/** `subProcessors` — the providers, as a table (and as cards on a phone). */
export function SubProcessors({ section }: SectionProps<SubProcessorsSection>) {
  const tbc = (region: string) => region === section.status;
  const where = (r: SubProcessorsSection["rows"][number]) => {
    const code = r.country?.toUpperCase();
    if (tbc(r.region))
      return (
        <span className="inline-flex items-center gap-1.5 text-muted">
          <Clock aria-hidden="true" className="size-3.5 flex-none" />
          {r.region}
        </span>
      );
    return (
      <span className="inline-flex items-center gap-1.5">
        {isFlagCode(code) ? <Flag code={code} /> : null}
        {r.region}
      </span>
    );
  };
  const [purpose, data, region, vendor] = section.columns;
  return (
    <Section section={section}>
      <div className="overflow-hidden rounded-(--radius-lg) bg-surface shadow-(--surface-shadow) max-md:hidden">
        <table className="ld-compare tr-subs">
          <colgroup>
            <col className="w-[32%]" />
            <col className="w-[30%]" />
            <col className="w-[18%]" />
            <col />
          </colgroup>
          <thead>
            <tr>
              {section.columns.map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {section.rows.map((r) => (
              <tr key={`${r.purpose}-${r.vendor ?? ""}`}>
                <th className="font-normal" scope="row">
                  {r.purpose}
                </th>
                <td className="text-muted">{r.data}</td>
                <td>{where(r)}</td>
                <td className="font-semibold">
                  {r.vendor ?? <span className="font-normal text-muted">{section.status}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="flex flex-col gap-2 md:hidden">
        {section.rows.map((r) => (
          <li
            key={`${r.purpose}-${r.vendor ?? ""}`}
            className="flex flex-col gap-1.5 rounded-(--radius-lg) bg-surface p-4 shadow-(--surface-shadow)"
          >
            <b className="font-semibold">{r.vendor ?? section.status}</b>
            <span className="ld-fine">{where(r)}</span>
            <span className="ld-small">
              <span className="sr-only">{purpose}: </span>
              {r.purpose}
            </span>
            <span className="ld-fine text-muted">
              <span className="sr-only">{data}: </span>
              {r.data}
            </span>
            <span className="sr-only">
              {region}, {vendor}
            </span>
          </li>
        ))}
      </ul>
      <p className="ld-fine mt-4 text-muted">{section.note}</p>
    </Section>
  );
}

/* --------------------------------------------------------------------------------- roadmap */

/** `certRoadmap` — the certifications we are working towards, never one we hold. */
export function CertRoadmap({ section }: SectionProps<CertRoadmapSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section bare head={false} id={id} labelledBy={`${id}-heading`} tight tone={section.tone}>
      <div className="grid items-center gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-w-0 flex-col items-start gap-4">
          <SideHead
            eyebrow={section.eyebrow}
            id={id}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
        </div>
        <ul className="flex flex-col gap-3">
          {section.items.map((it) => (
            <li
              key={it.name}
              className="ld-feat flex-row! items-center! gap-5! max-sm:flex-col! max-sm:items-start!"
            >
              <Picto icon="shield" size="lg" />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-3">
                  <span className="ld-h3">{it.name}</span>
                  {section.statusLabels ? (
                    <PlaceChip kind="future">{section.statusLabels[it.status]}</PlaceChip>
                  ) : null}
                </span>
                <span className="ld-small text-muted">
                  {it.body}
                  {section.note ? ` ${section.note}` : null}
                </span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------------------------- DPA */

/** `dpaRequest` — what the DPA covers, beside the request form. */
export function DpaRequest({ section, site }: SectionProps<DpaRequestSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section bare head={false} id={id} labelledBy={`${id}-heading`} tone={section.tone}>
      <div className="grid items-start gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-w-0 flex-col items-start gap-5" {...legalLangAttrs(site.locale)}>
          <SideHead
            eyebrow={section.eyebrow}
            id={id}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
          <Checks items={section.points} />
          {section.links.length ? (
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {section.links.map((l) => (
                <More key={l.href} href={l.href}>
                  {l.label}
                </More>
              ))}
            </div>
          ) : null}
        </div>
        <DpaForm copy={site.settings.forms} labelledBy={`${id}-heading`} note={section.formNote} />
      </div>
    </Section>
  );
}

/* ------------------------------------------------------------------------------ disclosure */

/** `disclosure` — how to report a vulnerability: the address and the ground rules. */
export function Disclosure({ section, site }: SectionProps<DisclosureSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section bare head={false} id={id} labelledBy={`${id}-heading`} tight tone={section.tone}>
      <div className="grid items-start gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-w-0 flex-col items-start gap-4">
          <SideHead
            eyebrow={section.eyebrow}
            id={id}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
          <a
            aria-label={`${site.settings.labels.safety.securityContact}: ${section.contact}`}
            className="ld-h4 inline-flex items-center gap-2 rounded-(--radius) text-foreground underline-offset-3 transition-colors duration-150 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus active:opacity-80"
            href={`mailto:${section.contact}`}
          >
            <Envelope aria-hidden="true" className="size-[18px] text-mark" />
            {section.contact}
          </a>
        </div>
        <div className="flex flex-col gap-6">
          <ol className="ld-next">
            {section.guidelines.map((g) => (
              <li key={g}>
                <span className="pt-1">{g}</span>
              </li>
            ))}
          </ol>
          {section.links?.length ? (
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {section.links.map((l) => (
                <More key={l.href} href={l.href}>
                  {l.label}
                </More>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </Section>
  );
}
