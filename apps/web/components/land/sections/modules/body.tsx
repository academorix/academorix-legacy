/**
 * The body of a capability page (board LandModuleTemplate): overview figures, point cards, the
 * split with a bleeding scene, statements, plans, the checklist, the sample case, questions and
 * related pages. Server components; every word comes from the section.
 *
 * Motion (PAGE-TYPES 8 and 13), here so every page of the template inherits it: a section's head
 * wipes in behind the speed bars once and its marked word sweeps; card rows rise 60 ms apart
 * (`Stagger`); plan counts roll; screens wipe in and play their one live moment (`Scene`); a case's
 * steps lift in turn while its screen plays; related pages sit on the kit's sideways row; every
 * pressable card sinks 2% (`ld-press`).
 */
import { Check, CircleDashed } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties, ReactNode } from "react";

import type {
  ModuleCardsSection,
  ModuleCaseSection,
  ModuleChecklistSection,
  ModuleFaqSection,
  ModuleLook,
  ModuleOverviewSection,
  ModulePlansSection,
  ModuleRelatedSection,
  ModuleSaysSection,
  ModuleSplitSection,
  SectionBase,
} from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { MoreLabel, More, Picto, Section, Status } from "../../kit/base";
import type { ShotHolo } from "../../kit/holo-shot";
import { InverseStage } from "../../kit/inverse-stage";
import { Faq } from "../../kit/faq";
import { motion, PRESS, Roll, Wipe } from "../../kit/motion";
import { Rail } from "../../kit/rail";
import { Shot } from "../../kit/shot";
import { SmartLink } from "../../util/smart-link";
import type { SectionProps } from "../types";
import { overviewRow } from "./overview-row";
import { planPrice } from "./plan-price";
import {
  ANCHOR_CLASS,
  BoardScene,
  CheckList,
  Figure,
  frameThemeFor,
  Label,
  MarkTitle,
  momentClass,
  ProviderTile,
  Scene,
} from "./parts";

const TONE: Record<string, string> = { default: "", muted: "alt", night: "dark ld-band" };

/** The colour behind a section, the tail of its speed-bar wipe (set per tone in modules.css). */
const GROUND = "var(--mod-ground, var(--background))";

/** A section's head block: it wipes in behind the speed bars once, and its marked word sweeps. */
function HeadWipe({
  as,
  className,
  children,
}: {
  as?: "header" | "div";
  className?: string;
  children: ReactNode;
}) {
  return (
    <Wipe also={["mark"]} as={as} bg={GROUND} className={className}>
      {children}
    </Wipe>
  );
}

/**
 * The frame of a template section (a kit `Section` with its own head): anchor (offset for the header
 * and the product bar), tone; the page's one night section is its product stage, the inverse of the
 * page (PAGE-TYPES 18). Named by its title or, without one, by `label`.
 */
const BAND = {
  bare: true,
  head: false,
  kind: `mod-sec ${ANCHOR_CLASS}`,
  nightFrame: InverseStage,
  ownHead: true,
  wrapKind: "relative",
} as const;

/** The bold look's class, before the section's own (the order of the class list is part of the markup). */
const boldOf = (section: SectionBase & { look?: ModuleLook }) =>
  section.look === "bold" && "is-bold";

/*
 * Titles and ledes are the same at every width: a phone shows everything desktop says (ACA-2291),
 * so the shorter phone versions the boards drew (`phoneTitle`, `phoneLede`, `phoneBody`) are not
 * drawn.
 */
function H2({ section, className }: { section: SectionBase; className?: string }) {
  if (!section.title) return null;
  const id = section.anchor ?? section._key;
  return (
    <h2 className={cn("ld-h2", className)} id={`${id}-heading`}>
      <MarkTitle mark={section.titleMark} title={section.title} />
    </h2>
  );
}

/** A lede (or body). */
function Lede({ text, className }: { text?: string; className: string }) {
  if (!text) return null;
  return <p className={className}>{text}</p>;
}

/** Label, title and lede: side by side (title on the start side) or stacked. */
function ModHead({
  section,
  layout = "split",
  after,
}: {
  section: SectionBase;
  layout?: "split" | "stack" | "center";
  /** Lines under the lede (a chip, a link). */
  after?: ReactNode;
}) {
  const label = section.eyebrow ? <Label>{section.eyebrow}</Label> : null;
  if (layout === "stack" || layout === "center")
    return (
      <HeadWipe
        as="header"
        className={cn("mod-head", layout === "center" ? "is-center" : "is-stack")}
      >
        {label}
        <H2 section={section} />
        <Lede className="ld-lead text-muted" text={section.lede} />
        {after}
      </HeadWipe>
    );
  return (
    <HeadWipe as="header" className="mod-head is-split">
      <div className="flex flex-col gap-4">
        {label}
        <H2 section={section} />
      </div>
      {section.lede || after ? (
        <div className="flex flex-col gap-4">
          <Lede className="mod-lede text-muted" text={section.lede} />
          {after}
        </div>
      ) : null}
    </HeadWipe>
  );
}

/* ----------------------------------------------------------------------------- overview */

export function ModuleOverview({ section, site }: SectionProps<ModuleOverviewSection>) {
  const { lead, layout, figures } = overviewRow(section);
  const st = section.status && section.status !== "shipped" ? section.status : null;
  const after =
    st || section.link ? (
      <>
        {st ? (
          <p className="flex flex-wrap items-center gap-2 text-muted">
            <Status kind={st}>{site.settings.land.status[st]}</Status>
            {section.statusNote ? <span>{section.statusNote}</span> : null}
          </p>
        ) : null}
        {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
      </>
    ) : null;
  return (
    <Section {...BAND} className={boldOf(section) || undefined} section={section}>
      <ModHead after={after} layout={section.headLayout} section={section} />
      {lead ? (
        <BoardScene board={lead} className="mod-figs-lead" uid={`${section._key}-board`} />
      ) : null}
      <div
        className={cn("mod-figs", `is-${layout}`, lead && "is-row", section.panel && "is-panel")}
      >
        {figures.map((f, i) => (
          <Figure
            key={f.shot.src}
            delay={Math.min(i, 2) * 80}
            figure={f}
            uid={`${section._key}-${i}`}
            settings={site.settings}
            theme={frameThemeFor(section.tone)}
            sizes={
              layout === "wideTwo" && i === 0
                ? "(max-width: 1279px) 94vw, 1200px"
                : layout === "two"
                  ? "(max-width: 767px) 94vw, 700px"
                  : "(max-width: 767px) 94vw, 400px"
            }
          />
        ))}
      </div>
      {section.footnote ? <p className="ld-cap mt-7">{section.footnote}</p> : null}
    </Section>
  );
}

/* -------------------------------------------------------------------------------- cards */

export function ModuleCards({ section, site }: SectionProps<ModuleCardsSection>) {
  const cards = (
    <div className="mod-cards" {...motion("stagger")}>
      {section.cards.map((c) => (
        <div key={c.title} className="mod-card">
          <h3 className="ld-h4">{c.title}</h3>
          <CheckList items={c.items} settings={site.settings} />
        </div>
      ))}
    </div>
  );
  // the head at the start, the cards stacked beside it (the board's `lm-duo`, 5 to 7)
  if (section.headLayout === "duo")
    return (
      <Section {...BAND} className={boldOf(section) || undefined} section={section}>
        <div className="mod-duo">
          <HeadWipe className="mod-duo-t">
            {section.eyebrow ? <Label>{section.eyebrow}</Label> : null}
            <H2 section={section} />
            <Lede className="ld-lead text-muted" text={section.lede} />
          </HeadWipe>
          {cards}
        </div>
      </Section>
    );
  return (
    <Section {...BAND} className={boldOf(section) || undefined} section={section}>
      <ModHead layout={section.headLayout} section={section} />
      {cards}
    </Section>
  );
}

/* -------------------------------------------------------------------------------- split */

export function ModuleSplit({ section, site }: SectionProps<ModuleSplitSection>) {
  const id = section.anchor ?? section._key;
  const kind = section.scene ?? "bleed";
  const bleed = kind === "bleed" && !section.card;
  const tablet = kind === "tablet" && !section.card;
  const words = (
    <div className="mod-split-t">
      {section.eyebrow || section.title ? (
        <HeadWipe className="flex flex-col items-start gap-6">
          {section.eyebrow ? <Label>{section.eyebrow}</Label> : null}
          <H2 section={section} />
        </HeadWipe>
      ) : null}
      {section.quote ? (
        section.quoteStyle === "quote" ? (
          <blockquote className="mod-quote">{section.quote}</blockquote>
        ) : (
          <p className="mod-pain">{section.quote}</p>
        )
      ) : null}
      <Lede className="ld-lead text-muted" text={section.lede} />
      <Lede className="mod-p text-muted" text={section.body} />
      {section.points?.length ? (
        <ul className="mod-points">
          {section.points.map((p) => (
            <li key={p.title}>
              {p.icon ? <Icon className="mod-point-i" name={p.icon} /> : <span />}
              <span className="flex flex-col gap-1">
                <b>{p.title}</b>
                <span className="text-muted">{p.body}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {section.checks?.length ? (
        <CheckList items={section.checks.map((text) => ({ text }))} settings={site.settings} />
      ) : null}
      {section.groups?.length ? (
        <div className="mod-split-groups">
          {section.groups.map((g) => (
            <div key={g.title} className="mod-ck-col">
              <h3 className="ld-label">{g.title}</h3>
              <CheckList items={g.items} settings={site.settings} />
            </div>
          ))}
        </div>
      ) : null}
      {section.link ? <More href={section.link.href}>{section.link.label}</More> : null}
    </div>
  );
  const card = section.card ? (
    <div className="ld-feat mod-split-card">
      {section.card.pictogram || section.card.icon ? (
        <Picto icon={section.card.icon} pictogram={section.card.pictogram} size="sm" />
      ) : null}
      <h3 className="ld-h3 flex flex-wrap items-center gap-2.5">
        {section.card.title}
        {section.card.status && section.card.status !== "shipped" ? (
          <Status kind={section.card.status}>
            {site.settings.land.status[section.card.status]}
          </Status>
        ) : null}
      </h3>
      <p className="ld-small">{section.card.body}</p>
      {section.card.link ? (
        <More href={section.card.link.href}>{section.card.link.label}</More>
      ) : null}
    </div>
  ) : null;
  // a tablet is the kit's own tablet frame (a thin neutral edge), drawn bare: no tray around it
  // the app's holo cards stand where the scene's flat cards stood (kit/holo-shot, owner round 4), on
  // the band's theme: Night is dark, any other band follows the visitor's
  const holo: ShotHolo | undefined = section.holoCards
    ? {
        cards: section.holoCards.cards,
        labels: section.holoCards.labels,
        theme: section.tone === "night" ? "dark" : "page",
      }
    : undefined;
  const scene = section.shot ? (
    tablet ? (
      <div className="mod-split-s is-tablet">
        <Wipe bg={GROUND} className={cn(section.phoneShot && "max-md:hidden")}>
          <Shot caption={false} shot={section.shot} sizes="(max-width: 767px) 100vw, 640px" />
        </Wipe>
        {section.phoneShot ? (
          <Wipe bg={GROUND} className="md:hidden">
            <Shot caption={false} shot={section.phoneShot} sizes="100vw" />
          </Wipe>
        ) : null}
      </div>
    ) : (
      <div
        className={cn(
          "mod-split-s",
          bleed ? "is-bleed" : kind === "plain" ? "is-plain" : "is-tray",
        )}
        style={section.sceneWidth && !bleed ? { maxWidth: section.sceneWidth } : undefined}
      >
        <Scene
          className={cn(section.phoneShot && "max-md:hidden")}
          cropped
          holo={holo}
          shot={section.shot}
          sizes="(max-width: 767px) 100vw, 820px"
          theme={frameThemeFor(section.tone)}
        />
        {section.phoneShot ? (
          <Scene
            className="md:hidden"
            cropped
            holo={holo}
            shot={section.phoneShot}
            sizes="100vw"
            theme={frameThemeFor(section.tone)}
          />
        ) : null}
      </div>
    )
  ) : null;
  return (
    <section
      aria-label={section.title ? undefined : section.eyebrow}
      aria-labelledby={section.title ? `${id}-heading` : undefined}
      className={cn(
        "ld-sec mod-sec mod-split",
        ANCHOR_CLASS,
        TONE[section.tone ?? "default"],
        section.look === "bold" && "is-bold",
        bleed && "is-bleed",
      )}
      id={id}
    >
      <div
        className={cn(
          "ld-wrap mod-split-g relative",
          section.flip && "is-flip",
          tablet && "is-duo",
        )}
      >
        {words}
        {card ?? scene}
      </div>
    </section>
  );
}

/* --------------------------------------------------------------------------------- says */

export function ModuleSays({ section }: SectionProps<ModuleSaysSection>) {
  return (
    <Section
      {...BAND}
      className={cn(boldOf(section), "tight")}
      label={section.items.map((i) => i.title).join(", ")}
      section={section}
    >
      {section.note ? <p className="ld-cap mb-8">{section.note}</p> : null}
      <ul className="mod-says" {...motion("stagger")}>
        {section.items.map((it) => (
          <li key={it.title}>
            <h2 className="ld-h2">{it.title}</h2>
            <p className="ld-small text-muted">{it.body}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}

/* -------------------------------------------------------------------------------- plans */

export function ModulePlans({ section, site }: SectionProps<ModulePlansSection>) {
  const extra = section.extra;
  return (
    <Section {...BAND} className={boldOf(section) || undefined} section={section}>
      <ModHead layout="stack" section={section} />
      <ul className="mod-plans" {...motion("stagger")}>
        {section.plans.map((p) => {
          // the plan's price is its card's second big figure (PAGE-TYPES 22): "from" before it, the
          // period and the tax note under it
          const price = planPrice(p.price);
          return (
            <li key={p.name} className={cn("mod-plan", p.highlight && "is-on")}>
              <span className="ld-fine">{p.name}</span>
              <b className="mod-plan-n">
                {/\d/.test(p.count) ? <Roll value={p.count} /> : p.count}
              </b>
              <span className="ld-small">{p.body}</span>
              {price.figure ? (
                <span className="mod-plan-p">
                  <span className="mod-plan-pv">
                    {price.lead ? <small>{price.lead}</small> : null}
                    <Roll value={price.figure} />
                  </span>
                  {price.note ? <span className="ld-fine">{price.note}</span> : null}
                </span>
              ) : (
                <span className="ld-fine">{p.price}</span>
              )}
            </li>
          );
        })}
      </ul>
      {extra ? (
        <div className="mod-plans-extra">
          <div className="flex flex-col items-start gap-4">
            <h3 className="ld-h3 flex flex-wrap items-center gap-2.5">
              {extra.title}
              {extra.status && extra.status !== "shipped" ? (
                <Status kind={extra.status}>{site.settings.land.status[extra.status]}</Status>
              ) : null}
            </h3>
            <p className="mod-lede text-muted">{extra.body}</p>
            {extra.link ? <More href={extra.link.href}>{extra.link.label}</More> : null}
          </div>
          {extra.shot ? (
            <Scene className="mod-tray" shot={extra.shot} sizes="(max-width: 767px) 94vw, 660px" />
          ) : null}
        </div>
      ) : null}
    </Section>
  );
}

/* ---------------------------------------------------------------------------- checklist */

/**
 * "Built for how you work" (ACA-2299): ONE design for every capability page. The head (label,
 * title, lede), then one card per group on the white surface with a fine edge and no shadow: the
 * group's icon in its tile (its number when the document names no icon), its name and one-line
 * note, a hairline, then its points behind a tick (or the brand slash, per `marker`). A point not
 * on sale yet shows a dashed mark and the Coming chip (an icon and the word, never colour alone).
 * The cards rise in turn through the shared in-view stagger (reduced motion: settled at once).
 * Columns: one on a phone, two on a tablet, three on a desktop; two or four groups sit two by two
 * with their points in two columns, so no card is left alone on a row. `layout` is not read.
 */
export function ModuleChecklist({ section, site }: SectionProps<ModuleChecklistSection>) {
  const marker = section.marker ?? "slash";
  const id = section.anchor ?? section._key;
  const count = section.groups.length;
  return (
    <Section {...BAND} className={boldOf(section) || undefined} section={section}>
      <ModHead layout={section.lede ? "split" : "stack"} section={section} />
      <div className="mod-ck-grid" data-groups={count} {...motion("stagger")}>
        {section.groups.map((g, i) => (
          <div key={g.title} className="mod-ck-card">
            <div className="mod-ck-card-h">
              <Picto className="mod-ck-ico" icon={g.icon}>
                {g.icon ? undefined : (
                  <span className="mod-ck-n">{String(i + 1).padStart(2, "0")}</span>
                )}
              </Picto>
              <div className="mod-ck-card-t">
                <h3 id={`${id}-g${i}`}>{g.title}</h3>
                {g.note ? <p>{g.note}</p> : null}
              </div>
            </div>
            <ul aria-labelledby={`${id}-g${i}`} className="mod-ck-list">
              {g.items.map((it) => (
                <li key={it.text} className={cn(it.status === "coming" && "is-coming")}>
                  {it.status === "coming" ? (
                    <CircleDashed aria-hidden="true" className="mod-ck-mk" />
                  ) : marker === "check" ? (
                    <Check aria-hidden="true" className="mod-ck-mk" />
                  ) : (
                    <span aria-hidden="true" className="mod-ck-mk is-slash" />
                  )}
                  <span className="mod-check-t">
                    <span>{it.text}</span>
                    {it.logos?.map((l) => (
                      <ProviderTile key={l} name={l} />
                    ))}
                    {it.plan ? <Status kind="module">{it.plan}</Status> : null}
                    {it.status === "coming" ? (
                      <Status kind="coming">{site.settings.land.status.coming}</Status>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Section>
  );
}

/* --------------------------------------------------------------------------------- case */

export function ModuleCase({ section }: SectionProps<ModuleCaseSection>) {
  const id = section.anchor ?? section._key;
  const phone = section.phoneShot;
  return (
    <Section {...BAND} className={boldOf(section) || undefined} section={section}>
      <HeadWipe as="header" className="mod-stage-h">
        {section.eyebrow ? <Label note={section.eyebrowNote}>{section.eyebrow}</Label> : null}
        <H2 section={section} />
      </HeadWipe>
      {/* the card is the live moment: its screen plays while its steps lift in turn. It is always a
          light card when it sits on the page's inverse stage (tone night). */}
      <article
        aria-labelledby={`${id}-case`}
        className={cn(
          "mod-case",
          section.tone === "night" && "light",
          momentClass(section.shot.src),
        )}
        {...(momentClass(section.shot.src) ? motion("live") : {})}
      >
        <div className="mod-case-t">
          <div className="mod-case-top">
            <Status className="self-start" kind="sample">
              {section.sample}
            </Status>
            <p className="ld-fine">
              <b className="font-semibold text-foreground">{section.kicker}</b>
              {section.kickerNote ? (
                <>
                  <span aria-hidden="true"> · </span>
                  {section.kickerNote}
                </>
              ) : null}
            </p>
            <h3
              className={section.caseStyle === "display" ? "ld-h2" : "mod-case-h"}
              id={`${id}-case`}
            >
              {section.caseTitle}
            </h3>
            {section.body ? <p className="ld-small text-muted">{section.body}</p> : null}
          </div>
          <ol
            className={cn("mod-steps", section.steps.some((s) => s.time) && "is-timed")}
            style={{ "--n": section.steps.length } as CSSProperties}
          >
            {section.steps.map((s, i) => (
              <li key={s.lead} style={{ "--i": i } as CSSProperties}>
                {s.time ? <span className="mod-step-time">{s.time}</span> : null}
                <span>
                  <b>{s.lead}</b> {s.text}
                </span>
              </li>
            ))}
          </ol>
        </div>
        <div className="mod-case-s">
          <Scene
            bg="var(--ld-tint)"
            className={cn(phone && "max-md:hidden")}
            live={false}
            shot={section.shot}
            sizes="(max-width: 767px) 94vw, 700px"
          />
          {phone ? (
            <Scene
              bg="var(--ld-tint)"
              className="md:hidden"
              live={false}
              shot={phone}
              sizes="94vw"
            />
          ) : null}
        </div>
      </article>
      {section.footnote ? <p className="ld-cap mod-stage-cap">{section.footnote}</p> : null}
    </Section>
  );
}

/* ---------------------------------------------------------------------------------- faq */

export function ModuleFaq({ section }: SectionProps<ModuleFaqSection>) {
  return (
    <Section
      {...BAND}
      className={boldOf(section) || undefined}
      section={section}
      wrapClassName="mod-faq"
    >
      <HeadWipe as="header" className="flex flex-col gap-4">
        {section.eyebrow ? <Label>{section.eyebrow}</Label> : null}
        <H2 section={section} />
        <Lede className="mod-p text-muted" text={section.lede} />
      </HeadWipe>
      <Faq group={section._key} items={section.items} openFirst />
    </Section>
  );
}

/* ------------------------------------------------------------------------------ related */

export function ModuleRelated({ section }: SectionProps<ModuleRelatedSection>) {
  const id = section.anchor ?? section._key;
  const cards = section.items.map((it) => (
    <SmartLink
      key={it.href}
      className={cn("ld-feat mod-link-card", PRESS)}
      href={it.href}
      icon={false}
    >
      <b className="ld-small font-semibold">{it.title}</b>
      <span className="ld-fine">{it.body}</span>
      <MoreLabel className="mt-auto text-sm">{section.linkLabel}</MoreLabel>
    </SmartLink>
  ));
  const sideways = section.previousLabel && section.nextLabel;
  return (
    <Section {...BAND} className={cn(boldOf(section), "tight")} section={section}>
      {sideways ? (
        <Rail
          bleed
          className="mod-related-rail"
          gap={12}
          head={
            section.title ? (
              <h2 className="ld-h4" id={`${id}-heading`}>
                {section.title}
              </h2>
            ) : undefined
          }
          itemClassName="mod-related-item"
          labels={{
            region: section.title ?? section.linkLabel,
            previous: section.previousLabel ?? "",
            next: section.nextLabel ?? "",
          }}
          motion="stagger"
        >
          {cards}
        </Rail>
      ) : (
        <>
          {section.title ? (
            <h2 className="ld-h4 mb-5" id={`${id}-heading`}>
              {section.title}
            </h2>
          ) : null}
          <ul className="mod-related" {...motion("stagger")}>
            {cards.map((c) => (
              <li key={c.key}>{c}</li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}
