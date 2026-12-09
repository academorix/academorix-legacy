/**
 * The sections of `/security` and `/trust/data-residency` (boards LandSecurityPage and
 * LandDataResidency, canvas v43: light pages), and the trust centre's grouped provider table
 * (board LandSecurity). Server components; nothing here is interactive beyond links.
 *
 * Every section carries its anchor (`tr-anchor`: room for the header and the product bar when it
 * is the target of a link), a hairline above it when it follows another of these sections, and the
 * page's two guide lines at the edges of the 1200 column (`tr-guides`), as the boards draw them.
 * Their labels are the boards' slash and bold words (`tr-label`), not the uppercase eyebrow.
 */
import { ArrowDown, Check, Clock } from "@gravity-ui/icons";
import { dataRegion } from "@/src/functions/marketing/residency.function";
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import {
  pathOf,
  type ProductShot,
  type RegionCellsSection,
  type SubProcessorTableSection,
  type Tone,
  type TrustCardsSection,
  type TrustChecksSection,
  type TrustClosingSection,
  type TrustNextSection,
  type TrustProvidersSection,
  type TrustQaSection,
  type TrustRoadmapSection,
  type TrustRowSection,
  type TrustSaysSection,
  type TrustStepsSection,
  type TrustWallsSection,
} from "@/src/constants/marketing/content";

import { Icon } from "../../brand/icon";
import { Bars, Cap, Checks, Eyebrow, More, Picto, Status, Title } from "../../kit/base";
import { Cta } from "../../kit/cta";
import { Faq } from "../../kit/faq";
import { Shot } from "../../kit/shot";
import { RelatedFor } from "../../util/related-products";
import type { SectionProps } from "../types";
import { CertificateSeal } from "../verification/seal";
import { InverseStage } from "../../kit/inverse-stage";
import { CountryFlag as Flag, isCountryCode as isFlagCode } from "../../kit/country-flag";
import { ProviderName } from "./provider-name";
import { legalLangAttrs } from "@/src/constants/marketing/content/legal-text.constant";

const TONE: Record<Tone, string> = { default: "", muted: "alt", night: "" };

/** One section of these pages: anchor, tone, the hairline between sections and the 1200 wrap. */
function Sec({
  id,
  tone,
  tight,
  labelled = true,
  guides = true,
  className,
  children,
}: {
  id: string;
  tone?: Tone;
  tight?: boolean;
  labelled?: boolean;
  /** The page's guide lines at the edges of the column (not on the trust centre's table). */
  guides?: boolean;
  className?: string;
  children: ReactNode;
}) {
  // a Night section is the page's inverse stage (PAGE-TYPES 18): Night on a light page, Paper on a dark one
  const Tag = tone === "night" ? InverseStage : "section";
  return (
    <Tag
      aria-labelledby={labelled ? `${id}-heading` : undefined}
      className={cn(
        "ld-sec tr-sec tr-anchor",
        guides && tone !== "night" && "tr-guides",
        tight && "tight",
        TONE[tone ?? "default"],
        className,
      )}
      id={id}
    >
      <div className="ld-wrap">{children}</div>
    </Tag>
  );
}

/** The boards' label: the slanted bar and the bold words ("Tenant isolation"). */
export function Label({ children }: { children: ReactNode }) {
  return (
    <p className="tr-label">
      <b>{children}</b>
    </p>
  );
}

/** Label (or the uppercase eyebrow), title and lede, stacked. */
function Words({
  id,
  eyebrow,
  title,
  mark,
  lede,
  upper,
}: {
  id: string;
  eyebrow?: string;
  title?: string;
  mark?: string;
  lede?: string;
  /** The trust centre's uppercase eyebrow instead of the label. */
  upper?: boolean;
}) {
  return (
    <>
      {eyebrow ? upper ? <Eyebrow>{eyebrow}</Eyebrow> : <Label>{eyebrow}</Label> : null}
      {title ? (
        <Title id={`${id}-heading`} mark={mark}>
          {title}
        </Title>
      ) : null}
      {lede ? <p className="ld-lead text-muted">{lede}</p> : null}
    </>
  );
}

/** The title on the start side, the lede on the end side, lined up at the bottom. */
function SplitHead({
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
    <div className="mb-10 grid items-end gap-x-(--ld-col-gap) gap-y-4 max-md:mb-8 min-[900px]:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
      <div className="flex min-w-0 flex-col items-start gap-4">
        <Words eyebrow={eyebrow} id={id} mark={mark} title={title} />
      </div>
      {lede ? <p className="ld-lead text-muted">{lede}</p> : null}
    </div>
  );
}

/** A provider's name as a tile with its mark ("Works with", PAGE-TYPES section 5). */
function Tile({ children, small }: { children: string; small?: boolean }) {
  return <ProviderName name={children} small={small} />;
}

/** A caption with a bold start. */
function Caption({ lead, text }: { lead?: string; text?: string }) {
  if (!lead && !text) return null;
  return (
    <Cap>
      {/* one run of text: the caption is a flex row (its slanted bar first), so the bold start
          and the rest share a span and wrap as one line */}
      <span>
        {lead ? <b className="font-semibold text-foreground">{lead}</b> : null}
        {lead && text ? " " : null}
        {text}
      </span>
    </Cap>
  );
}

/* ------------------------------------------------------------------- grouped provider table */

/** `subProcessorTable` — the providers, grouped by purpose (cards on a phone). */
export function SubProcessorTable({ section, site }: SectionProps<SubProcessorTableSection>) {
  const id = section.anchor ?? section._key;
  // The sub-processor list is DPA text: the approved English in a language with no native review.
  const legal = legalLangAttrs(site.locale);
  const where = (r: SubProcessorTableSection["groups"][number]["rows"][number]) => {
    const code = r.country?.toUpperCase();
    return (
      <span className="inline-flex items-center gap-2">
        {isFlagCode(code) ? <Flag code={code} /> : null}
        {r.location}
      </span>
    );
  };
  const [purpose, data, location] = section.columns;
  return (
    <Sec guides={false} id={id} tone={section.tone}>
      <div className="mb-10 flex max-w-[640px] flex-col items-start gap-4 max-md:mb-8" {...legal}>
        <Words
          upper
          eyebrow={section.eyebrow}
          id={id}
          lede={section.lede}
          mark={section.titleMark}
          title={section.title}
        />
      </div>
      <div
        className="overflow-hidden rounded-(--radius-lg) bg-surface shadow-(--surface-shadow) max-md:hidden"
        {...legal}
      >
        <table className="tr-gtab">
          <colgroup>
            <col className="w-[32%]" />
            <col className="w-[34%]" />
            <col className="w-[17%]" />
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
          {section.groups.map((g) => (
            <tbody key={g.label}>
              <tr className="tr-grp">
                <th colSpan={4} scope="rowgroup">
                  {g.label}
                </th>
              </tr>
              {g.rows.map((r) => (
                <tr key={`${r.purpose}-${r.provider}`}>
                  <th className="font-normal" scope="row">
                    {r.purpose}
                  </th>
                  <td className="text-muted">{r.data}</td>
                  <td>{where(r)}</td>
                  <td>
                    <Tile small>{r.provider}</Tile>
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <div className="flex flex-col gap-6 md:hidden" {...legal}>
        {section.groups.map((g) => (
          <div key={g.label} className="flex flex-col gap-2">
            <h3 className="ld-label text-muted">{g.label}</h3>
            <ul className="flex flex-col gap-2">
              {g.rows.map((r) => (
                <li
                  key={`${r.purpose}-${r.provider}`}
                  className="flex flex-col items-start gap-2 rounded-(--radius-lg) bg-surface p-4 shadow-(--surface-shadow)"
                >
                  <Tile small>{r.provider}</Tile>
                  <span className="ld-small">
                    <span className="sr-only">{purpose}: </span>
                    {r.purpose}
                  </span>
                  <span className="ld-fine text-muted">
                    <span className="sr-only">{data}: </span>
                    {r.data}
                  </span>
                  <span className="ld-fine">
                    <span className="sr-only">{location}: </span>
                    {where(r)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      {section.note ? (
        <p className="ld-fine mt-4 text-muted" {...legal}>
          {section.note}
        </p>
      ) : null}
    </Sec>
  );
}

/* ---------------------------------------------------------------------------------- says */

/** `trustSays` — three statements in display type, each with a line under it. */
export function TrustSays({ section }: SectionProps<TrustSaysSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Sec id={id} labelled={false} tight tone={section.tone}>
      <ul className="tr-says">
        {section.items.map((it) => (
          <li key={it.title}>
            <p className="tr-say-t">{it.title}</p>
            <p className="ld-small text-muted">
              {it.body}
              {it.link ? (
                <>
                  {" "}
                  <More className="inline-flex" href={it.link.href}>
                    {it.link.label}
                  </More>
                </>
              ) : null}
            </p>
          </li>
        ))}
      </ul>
    </Sec>
  );
}

/* ----------------------------------------------------------------------------------- rows */

function RowShot({ shot, lead, wide }: { shot: ProductShot; lead?: string; wide?: boolean }) {
  return (
    <figure className="flex min-w-0 flex-col gap-3">
      <Shot
        tray
        caption={false}
        className="w-full"
        shot={shot}
        sizes={wide ? "(max-width: 899px) 92vw, 663px" : "(max-width: 899px) 92vw, 480px"}
      />
      <Caption lead={lead} text={shot.caption} />
    </figure>
  );
}

/**
 * `trustRow` — words beside a screen, and an optional small screen under the words. A row with no
 * screen sets its checks (and link) beside the words.
 */
export function TrustRow({ section, site }: SectionProps<TrustRowSection>) {
  const id = section.anchor ?? section._key;
  const words = site.settings.land.status;
  if (!section.shot)
    return (
      <Sec id={id} tone={section.tone}>
        <div className="tr-row">
          <Words
            eyebrow={section.eyebrow}
            id={id}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
          <div className="flex min-w-0 flex-col items-start gap-5">
            {section.checks?.length ? <Checks items={section.checks} /> : null}
            {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
          </div>
        </div>
      </Sec>
    );
  return (
    <Sec id={id} tone={section.tone}>
      <div className={cn("tr-row", section.flip && "flip")}>
        <div className="flex min-w-0 flex-col items-start gap-5">
          <Words
            eyebrow={section.eyebrow}
            id={id}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
          {section.checks?.length ? <Checks items={section.checks} /> : null}
          {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
          {section.aside ? (
            <div className="mt-2 w-full">
              <Shot
                tray
                className="w-full"
                shot={section.aside}
                sizes="(max-width: 899px) 92vw, 480px"
                words={words}
              />
            </div>
          ) : null}
        </div>
        <RowShot lead={section.captionLead} shot={section.shot} wide />
      </div>
    </Sec>
  );
}

/* ---------------------------------------------------------------------------------- walls */

/** `trustWalls` — a request passes two checks and reaches its own academy's rows only. */
export function TrustWalls({ section }: SectionProps<TrustWallsSection>) {
  const id = section.anchor ?? section._key;
  const { flow } = section;
  const arrow = (
    <span aria-hidden="true" className="tr-w-ar">
      <ArrowDown />
    </span>
  );
  return (
    <Sec id={id} tone={section.tone}>
      <div className="tr-row">
        <div className="flex min-w-0 flex-col items-start gap-5">
          <Words
            eyebrow={section.eyebrow}
            id={id}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
          {section.checks?.length ? <Checks items={section.checks} /> : null}
        </div>
        <figure className="flex min-w-0 flex-col gap-3">
          <div className="tr-walls">
            <p className="tr-w-in">
              <span className="text-muted">{flow.requestLabel}</span>
              <span className="font-semibold">{flow.request}</span>
            </p>
            <ol className="flex flex-col gap-2">
              {flow.steps.map((s, i) => (
                <li key={s.title} className="flex flex-col gap-2">
                  {arrow}
                  <div className="tr-w-l">
                    <span aria-hidden="true" className="tr-w-n">
                      {i + 1}
                    </span>
                    <span className="flex min-w-0 flex-col gap-1">
                      <b className="font-semibold">{s.title}</b>
                      <span className="ld-fine text-muted">{s.body}</span>
                    </span>
                    <span className="flex text-mark [&_svg]:size-[22px]">
                      {s.icon ? <Icon name={s.icon} /> : null}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
            {arrow}
            <ul className="tr-w-out">
              {flow.outcomes.map((o) => (
                <li key={o.title} className={cn("tr-w-o", o.kind === "own" ? "own" : "none")}>
                  <b className="font-semibold">{o.title}</b>
                  <span className="ld-fine text-muted">{o.body}</span>
                </li>
              ))}
            </ul>
          </div>
          <Caption lead={section.captionLead} text={section.caption} />
        </figure>
      </div>
    </Sec>
  );
}

/* ---------------------------------------------------------------------------------- steps */

/** `trustSteps` — numbered cards, and the rules under them. */
export function TrustSteps({ section }: SectionProps<TrustStepsSection>) {
  const id = section.anchor ?? section._key;
  const head = {
    eyebrow: section.eyebrow,
    id,
    lede: section.lede,
    mark: section.titleMark,
    title: section.title,
  };
  return (
    <Sec id={id} tone={section.tone}>
      {section.split ? (
        <SplitHead {...head} />
      ) : (
        <div className="mb-10 flex max-w-[640px] flex-col items-start gap-4 max-md:mb-8">
          <Words {...head} />
        </div>
      )}
      <ol className="tr-g4">
        {section.items.map((it, i) => (
          <li key={it.title} className="tr-step">
            <span aria-hidden="true" className="tr-n">
              {i + 1}
            </span>
            <h3 className="ld-h4">{it.title}</h3>
            <p className="ld-small text-muted">{it.body}</p>
          </li>
        ))}
      </ol>
      {section.rules ? (
        <div className="tr-rules">
          <h3 className="ld-h4 text-muted">{section.rules.title}</h3>
          <ul>
            {section.rules.items.map((r) => (
              <li key={r}>
                <Check aria-hidden="true" />
                <span>{r}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Sec>
  );
}

/* ---------------------------------------------------------------------------------- cards */

function Card({ it }: { it: TrustCardsSection["items"][number] }) {
  return (
    <li className="ld-feat">
      {it.icon ? <Picto icon={it.icon} size="sm" /> : null}
      <h3 className="ld-h4">{it.title}</h3>
      <p className="ld-small text-muted">{it.body}</p>
    </li>
  );
}

/** `trustCards` — cards with an icon, beside the head or under it. */
export function TrustCards({ section }: SectionProps<TrustCardsSection>) {
  const id = section.anchor ?? section._key;
  const links = section.links?.length ? (
    <div className="flex flex-wrap gap-x-5 gap-y-2">
      {section.links.map((l) => (
        <More key={l.href} href={l.href}>
          {l.label}
        </More>
      ))}
    </div>
  ) : null;
  const note = section.note ? <Cap className="mt-6">{section.note}</Cap> : null;
  if (section.layout === "below")
    return (
      <Sec id={id} tone={section.tone}>
        <SplitHead
          eyebrow={section.eyebrow}
          id={id}
          lede={section.lede}
          mark={section.titleMark}
          title={section.title}
        />
        <ul className="tr-g4">
          {section.items.map((it) => (
            <Card key={it.title} it={it} />
          ))}
        </ul>
        {links ? <div className="mt-6">{links}</div> : null}
        {note}
      </Sec>
    );
  return (
    <Sec id={id} tone={section.tone}>
      <div className="tr-split">
        <div className="flex min-w-0 flex-col items-start gap-5">
          <Words
            eyebrow={section.eyebrow}
            id={id}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
          {links}
        </div>
        <div className="min-w-0">
          <ul className="tr-g2">
            {section.items.map((it) => (
              <Card key={it.title} it={it} />
            ))}
          </ul>
          {note}
        </div>
      </div>
    </Sec>
  );
}

/* -------------------------------------------------------------------------------- roadmap */

/** `trustRoadmap` — what holds today, and what comes next and then. */
export function TrustRoadmap({ section }: SectionProps<TrustRoadmapSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Sec id={id} tone={section.tone}>
      <SplitHead
        eyebrow={section.eyebrow}
        id={id}
        lede={section.lede}
        mark={section.titleMark}
        title={section.title}
      />
      <ul className="tr-g3">
        {section.items.map((it) => (
          <li key={it.title} className="tr-step">
            {it.tone === "ok" ? (
              <Status className="justify-self-start" kind="ok">
                {it.chip}
              </Status>
            ) : (
              <span className="ld-st justify-self-start">
                <Clock aria-hidden="true" />
                {it.chip}
              </span>
            )}
            <h3 className="ld-h4">{it.title}</h3>
            <Checks items={it.points} />
          </li>
        ))}
      </ul>
    </Sec>
  );
}

/* ------------------------------------------------------------------------------ providers */

/** `trustProviders` — the providers by name, as tiles or as a ledger of what each receives. */
export function TrustProviders({ section }: SectionProps<TrustProvidersSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Sec id={id} tone={section.tone}>
      <div className="tr-split">
        <div className="flex min-w-0 flex-col items-start gap-5">
          <Words
            eyebrow={section.eyebrow}
            id={id}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
          {section.links?.length ? (
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              {section.links.map((l) => (
                <More key={l.href} href={l.href}>
                  {l.label}
                </More>
              ))}
            </div>
          ) : null}
          {section.rows?.length && section.note ? <Cap>{section.note}</Cap> : null}
        </div>
        <div className="min-w-0">
          {section.tiles?.length ? (
            <ul className="flex flex-wrap gap-2.5">
              {section.tiles.map((t) => (
                <li key={t}>
                  <Tile>{t}</Tile>
                </li>
              ))}
            </ul>
          ) : null}
          {section.rows?.length ? (
            <ul className="tr-ledger">
              {section.rows.map((r) => (
                <li key={r.title}>
                  <div className="flex min-w-0 flex-col items-start gap-2">
                    <h3 className="ld-h4">{r.title}</h3>
                    <p className="ld-small text-muted">{r.body}</p>
                    <span className="mt-1 flex flex-wrap gap-2">
                      {r.providers.map((p) => (
                        <Tile key={p}>{p}</Tile>
                      ))}
                    </span>
                  </div>
                  <p className="flex flex-col gap-1">
                    <b className="ld-small font-semibold">{r.where}</b>
                    {r.whereNote ? <span className="ld-fine text-muted">{r.whereNote}</span> : null}
                  </p>
                </li>
              ))}
            </ul>
          ) : null}
          {!section.rows?.length && section.note ? (
            <Cap className="mt-4">{section.note}</Cap>
          ) : null}
        </div>
      </div>
    </Sec>
  );
}

/* -------------------------------------------------------------------------------- regions */

/**
 * `regionCells` — one card per data region; live or coming from the registry where it lists it. A
 * cell marked paused (a hosting location paused due to current circumstances, ACA-3137) is paused
 * whatever the registry says.
 */
export function RegionCells({ section }: SectionProps<RegionCellsSection>) {
  const id = section.anchor ?? section._key;
  const cells = section.cells.flatMap((c) => {
    const region = dataRegion(c.key);
    if (region?.status === "planned") return [];
    const paused = c.status === "paused";
    const live = !paused && (region ? region.status === "live" : c.status === "live");
    const code = (region?.country ?? c.flag)?.toUpperCase();
    return [{ ...c, live, paused, code: isFlagCode(code) ? code : undefined }];
  });
  return (
    <Sec id={id} tone={section.tone}>
      <SplitHead
        eyebrow={section.eyebrow}
        id={id}
        lede={section.lede}
        mark={section.titleMark}
        title={section.title}
      />
      <ul className="tr-g3">
        {cells.map((c) => (
          <li key={c.key} className="ld-feat">
            <span className="flex w-full items-start justify-between gap-3">
              <Picto icon="database" size="sm" />
              <Status kind={c.live ? "ok" : c.paused ? "paused" : "coming"}>{c.chip}</Status>
            </span>
            <h3 className="ld-h4 flex items-center gap-2">
              {c.code ? <Flag code={c.code} /> : null}
              {c.name}
            </h3>
            <p className="ld-small text-muted">{c.body}</p>
            <Checks items={c.points} />
          </li>
        ))}
      </ul>
    </Sec>
  );
}

/* --------------------------------------------------------------------------------- checks */

/** `trustChecks` — the head on the start side, a list of checks on the end side ("Who can see it"). */
export function TrustChecks({ section }: SectionProps<TrustChecksSection>) {
  const id = section.anchor ?? section._key;
  if (section.layout === "centre")
    return (
      <Sec id={id} tone={section.tone}>
        <div className="tr-centre">
          <div className="flex min-w-0 max-w-[62ch] flex-col items-center gap-4">
            <Words
              eyebrow={section.eyebrow}
              id={id}
              lede={section.lede}
              mark={section.titleMark}
              title={section.title}
            />
          </div>
          <ul className="tr-who4">
            {section.checks.map((c) => (
              <li key={c}>
                <Check aria-hidden="true" />
                <span>{c}</span>
              </li>
            ))}
          </ul>
        </div>
      </Sec>
    );
  return (
    <Sec id={id} tone={section.tone}>
      <div className="tr-split">
        <div className="flex min-w-0 flex-col items-start gap-5">
          <Words
            eyebrow={section.eyebrow}
            id={id}
            lede={section.lede}
            mark={section.titleMark}
            title={section.title}
          />
        </div>
        <ul className="tr-clist">
          {section.checks.map((c) => (
            <li key={c}>
              <Check aria-hidden="true" />
              <span>{c}</span>
            </li>
          ))}
        </ul>
      </div>
    </Sec>
  );
}

/* ------------------------------------------------------------------------------------- qa */

/**
 * `trustQa` — questions with their answers, all open, side by side; `variant: "accordion"` folds
 * the split layout's answers (kit `Faq`, the first one open).
 */
export function TrustQa({ section }: SectionProps<TrustQaSection>) {
  const id = section.anchor ?? section._key;
  if (section.layout === "split")
    return (
      <Sec id={id} tone={section.tone}>
        <div className="tr-qa-split">
          <div className="flex min-w-0 flex-col items-start gap-4">
            <Words
              eyebrow={section.eyebrow}
              id={id}
              lede={section.lede}
              mark={section.titleMark}
              title={section.title}
            />
          </div>
          {section.variant === "accordion" ? (
            <Faq group={`${id}-qa`} items={section.items} openFirst />
          ) : (
            <ul className="tr-qa-stack">
              {section.items.map((it) => (
                <li key={it.q} className="tr-step">
                  <h3 className="ld-h4">{it.q}</h3>
                  <p className="ld-small text-muted">{it.a}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Sec>
    );
  return (
    <Sec id={id} tone={section.tone}>
      <div className="mb-10 flex max-w-[640px] flex-col items-start gap-4 max-md:mb-8">
        <Words
          eyebrow={section.eyebrow}
          id={id}
          lede={section.lede}
          mark={section.titleMark}
          title={section.title}
        />
      </div>
      <ul className="tr-g3">
        {section.items.map((it) => (
          <li key={it.q} className="tr-step">
            <h3 className="ld-h4">{it.q}</h3>
            <p className="ld-small text-muted">{it.a}</p>
          </li>
        ))}
      </ul>
    </Sec>
  );
}

/* ------------------------------------------------------------------------------ prev, next */

/** `trustNext` — the previous / next cards of the page's sibling group, above the closing band. */
export function TrustNext({ section, doc, site }: SectionProps<TrustNextSection>) {
  return <RelatedFor id={section.anchor} locale={site.locale} path={pathOf(doc)} />;
}

/* ----------------------------------------------------------------------------- closing band */

const CLOSING_VARIANT = {
  primary: "primary",
  secondary: "secondary",
  tertiary: "ghost",
} as const;

/**
 * `trustClosing` — the closing band (the shell's `lk-cta` look) whose actions keep their own
 * variants, so the page's one lime action can stay the hero's (owner, 15 Nov): "Book a demo" as an
 * outline and "Start free trial" as a ghost button on `/trust/data-residency`.
 */
export function TrustClosing({ section }: SectionProps<TrustClosingSection>) {
  const id = section.anchor ?? section._key;
  const actions = [section.primary, section.secondary].flatMap((c, i) =>
    c ? [{ ...c, v: CLOSING_VARIANT[c.variant ?? (i ? "secondary" : "primary")] }] : [],
  );
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className="lk-cta tr-anchor"
      data-ld-lime-slab=""
      id={id}
    >
      <Bars className="lk-cta-bars" size="sm" />
      <div className="ld-wrap lk-cta-grid">
        <div className="flex min-w-0 flex-col items-start gap-5">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
        </div>
        <div className="lk-cta-act">
          {actions.map((c) => (
            <Cta key={c.href + c.label} block href={c.href} size="lg" variant={c.v}>
              {c.label}
            </Cta>
          ))}
          {section.fine ? <p className="ld-fine text-muted">{section.fine}</p> : null}
        </div>
        {section.seal ? <CertificateSeal seal={section.seal} /> : null}
      </div>
    </section>
  );
}
