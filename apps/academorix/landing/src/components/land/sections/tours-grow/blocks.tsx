/**
 * The sample case, numbered steps, the add-on price table, the works-with rows and the cards of
 * the "tours-grow" pages (canvas-v21-3 LandModuleWebsites, Marketing, Reports, Apps, Setup).
 * Server components; every word, price and status comes from the section.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type {
  GrowCardsSection,
  GrowCaseSection,
  GrowPlansSection,
  GrowPriceCell,
  GrowPricesSection,
  GrowProvidersSection,
  GrowStepsSection,
} from "@/src/constants/marketing/content";

import { Icon } from "../../brand/icon";
import { Checks, More, Picto, Section, Status } from "../../kit/base";
import { shotForLocale } from "../../kit/live-shot-variants";
import { motion, Roll } from "../../kit/motion";
import { Rail } from "../../kit/rail";
import type { SectionProps } from "../types";
import { BAND, Chip, GrowH2, GrowHead, GrowLabel, LivePic, sectionId, Tile } from "./parts";

/* --------------------------------------------------------------------------------- case */

export function GrowCase({ section, site }: SectionProps<GrowCaseSection>) {
  const id = sectionId(section);
  const settings = site.settings;
  // With sample figures the card is a report: the figures as whole cards above the screen, whose
  // own figure row (a captured crop) is moved out of sight in CSS.
  // Without `stats` (a document from before the field) the card keeps its earlier two columns.
  const stats = section.stats?.length ? section.stats : null;
  const head = (
    <>
      {section.cardLabel ? <GrowLabel settings={settings}>{section.cardLabel}</GrowLabel> : null}
      {section.sample ? (
        <Status className="self-start" kind="sample">
          {section.sample}
        </Status>
      ) : null}
      <h3
        className={section.caseStyle === "display" ? "tg-case-h" : "mod-case-h"}
        id={`${id}-case`}
      >
        {section.caseTitle}
      </h3>
      {section.body ? <p className="ld-small text-muted">{section.body}</p> : null}
    </>
  );
  return (
    <Section
      {...BAND}
      label={section.caseTitle}
      section={section}
      wrapClassName="flex flex-col gap-8"
    >
      {section.title ? (
        <header className="flex max-w-[720px] flex-col gap-4">
          <GrowLabel note={section.eyebrowNote} settings={settings}>
            {section.eyebrow}
          </GrowLabel>
          <GrowH2 section={section} />
        </header>
      ) : null}
      <article
        aria-labelledby={`${id}-case`}
        className={cn("mod-case tg-case", stats && "is-report")}
      >
        <div className="mod-case-t">
          {head}
          <dl className="tg-case-dl">
            {section.rows.map((r) => (
              <div key={r.term + r.text}>
                <dt>{r.term}</dt>
                <dd>{r.text}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="mod-case-s">
          {stats ? (
            <dl className="tg-case-stats">
              {stats.map((st) => (
                <div key={st.label}>
                  <dt>{st.label}</dt>
                  <dd className="tg-case-stat-v">{st.value}</dd>
                  {st.note ? <dd className="tg-case-stat-n">{st.note}</dd> : null}
                </div>
              ))}
            </dl>
          ) : null}
          <div className={stats ? "tg-case-pic" : undefined}>
            <LivePic
              shot={shotForLocale(section.shot, site.locale)}
              sizes="(max-width: 767px) 94vw, 700px"
            />
          </div>
        </div>
      </article>
    </Section>
  );
}

/* -------------------------------------------------------------------------------- steps */

export function GrowSteps({ section, site }: SectionProps<GrowStepsSection>) {
  return (
    <Section {...BAND} section={section}>
      <GrowHead section={section} settings={site.settings} />
      <ol className="tg-flow" {...motion("stagger")}>
        {section.items.map((it, i) => (
          <li key={it.title}>
            <span aria-hidden="true" className="tg-flow-n">
              {i + 1}
            </span>
            <h3 className="tg-flow-t">{it.title}</h3>
            <p className="ld-small text-muted">{it.body}</p>
          </li>
        ))}
      </ol>
    </Section>
  );
}

/* ------------------------------------------------------------------------------- prices */

const STATUS_KIND = { live: "ok", coming: "coming", beta: "beta" } as const;

function PriceCell({ cell }: { cell: GrowPriceCell }) {
  return (
    <td
      className={cn(
        "tg-pc",
        cell.kind === "included" && "is-inc",
        cell.kind === "not_sold" && "is-no",
      )}
    >
      <span className="tg-pc-v">
        {cell.kind === "included" ? <Check aria-hidden="true" /> : null}
        {cell.kind === "price" && /\d/.test(cell.text) ? <Roll value={cell.text} /> : cell.text}
      </span>
      {cell.sub ? <small>{cell.sub}</small> : null}
    </td>
  );
}

export function GrowPrices({ section, site }: SectionProps<GrowPricesSection>) {
  const id = sectionId(section);
  const [first, ...rest] = section.columns;
  const plans = rest.slice(0, -1);
  const statusHead = rest.at(-1);
  return (
    <Section {...BAND} section={section}>
      <GrowHead section={section} settings={site.settings} />
      <div
        aria-labelledby={`${id}-heading`}
        className="tg-book"
        role="region"
        // A wide table scrolls inside its own box on a phone; the box takes keyboard focus.
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th scope="col">{first}</th>
              {plans.map((p) => (
                <th key={p} scope="col">
                  {p}
                </th>
              ))}
              <th scope="col">{statusHead}</th>
            </tr>
          </thead>
          {section.groups.map((g) => (
            <tbody key={g.title}>
              <tr className="tg-book-grp">
                <th colSpan={section.columns.length} scope="colgroup">
                  {g.title}
                </th>
              </tr>
              {g.rows.map((r) => (
                <tr key={r.name}>
                  <th className="tg-book-n" scope="row">
                    <b>{r.name}</b>
                    {r.note ? <small>{r.note}</small> : null}
                  </th>
                  {r.cells.map((c, i) => (
                    <PriceCell key={plans[i] ?? i} cell={c} />
                  ))}
                  <td className="tg-book-s">
                    <Status kind={STATUS_KIND[r.status.kind]}>{r.status.label}</Status>
                    {r.statusNote ? <small>{r.statusNote}</small> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      {section.notes?.length ? (
        <div className="mt-6 flex flex-col gap-1.5">
          {section.notes.map((n) => (
            <p key={n} className="ld-small text-muted">
              {n}
            </p>
          ))}
        </div>
      ) : null}
    </Section>
  );
}

/* -------------------------------------------------------------------------------- plans */

/**
 * `growPlans` — the head (title on the start side, the lede on the far side), a cell per plan (a
 * value with its unit and a quiet line; a word such as "Included" in the display face) and notes
 * with an icon under it (board LandModuleShop, "An add-on, priced plainly").
 */
export function GrowPlans({ section, site }: SectionProps<GrowPlansSection>) {
  return (
    <Section {...BAND} section={section}>
      <GrowHead layout="split" section={section} settings={site.settings} />
      <dl className="tg-plans" {...motion("stagger")}>
        {section.plans.map((p) => (
          <div key={p.name}>
            <dt className="tg-plans-n">{p.name}</dt>
            <dd className={cn("tg-plans-v", !p.unit && "is-word")}>
              {/\d/.test(p.value) ? <Roll value={p.value} /> : p.value}
              {p.unit ? <small> {p.unit}</small> : null}
            </dd>
            {p.sub ? <dd className="ld-small text-muted">{p.sub}</dd> : null}
          </div>
        ))}
      </dl>
      {section.notes?.length ? (
        <ul className="tg-plan-notes">
          {section.notes.map((n) => (
            <li key={n.title}>
              {n.icon ? <Icon className="tg-plan-notes-i" name={n.icon} /> : null}
              <span className="flex flex-col gap-1">
                <h3 className="tg-plan-notes-t">{n.title}</h3>
                <p className="ld-small text-muted">{n.body}</p>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </Section>
  );
}

/* ---------------------------------------------------------------------------- providers */

export function GrowProviders({ section, site }: SectionProps<GrowProvidersSection>) {
  const settings = site.settings;
  return (
    <Section {...BAND} section={section}>
      <GrowHead section={section} settings={settings} />
      <ul className="tg-ww" {...motion("stagger")}>
        {section.rows.map((r) => (
          <li key={r.title} className="tg-ww-row">
            <span className="tg-ww-l">
              {r.icon ? <Picto icon={r.icon} size="sm" /> : null}
              <span className="flex flex-col gap-0.5">
                <h3 className="tg-ww-t">{r.title}</h3>
                <span className="ld-fine">{r.body}</span>
              </span>
            </span>
            <ul aria-label={r.title} className="tg-ww-p">
              {r.providers.map((p) => (
                <li key={p.name}>
                  <Tile settings={settings} size="sm" tile={p} />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {section.link ? (
        <p className="mt-8">
          <More href={section.link.href}>{section.link.label}</More>
        </p>
      ) : null}
    </Section>
  );
}

/* -------------------------------------------------------------------------------- cards */

export function GrowCards({ section, site }: SectionProps<GrowCardsSection>) {
  const settings = site.settings;
  const v = section.variant;
  return (
    <Section {...BAND} section={section}>
      <GrowHead section={section} settings={settings} />
      {v === "shots" && section.rail ? (
        <Rail
          bleed
          className="tg-rail"
          gap={16}
          itemClassName="tg-rail-item"
          labels={section.rail}
          motion="stagger"
        >
          {section.items.map((it) => (
            <div key={it.title} className="tg-card">
              {it.shot ? (
                <div className="tg-card-s">
                  <Chip className="tg-corner" settings={settings} status={it.status} />
                  <LivePic shot={it.shot} sizes="(max-width: 767px) 86vw, 400px" />
                </div>
              ) : null}
              <div className="flex flex-col gap-2.5 tg-card-b">
                <h3 className="ld-h3 flex flex-wrap items-center gap-2.5">{it.title}</h3>
                <p className="ld-small text-muted">{it.body}</p>
              </div>
            </div>
          ))}
        </Rail>
      ) : v === "grid" ? (
        <ul className="tg-grid" {...motion("stagger")}>
          {section.items.map((it) => (
            <li key={it.title}>
              <h3 className="tg-grid-t">{it.title}</h3>
              <p className="ld-small text-muted">{it.body}</p>
              <Chip className="self-start" settings={settings} status={it.status} />
            </li>
          ))}
        </ul>
      ) : (
        <ul className={cn("tg-cards", `is-${v}`)} {...motion("stagger")}>
          {section.items.map((it) => (
            <li key={it.title} className={cn(v === "shots" ? "tg-card" : "ld-feat tg-feat")}>
              {v === "shots" && it.shot ? (
                <div className="tg-card-s">
                  <Chip className="tg-corner" settings={settings} status={it.status} />
                  <LivePic shot={it.shot} sizes="(max-width: 767px) 94vw, 400px" />
                </div>
              ) : null}
              {v !== "shots" && it.icon ? <Picto icon={it.icon} size="sm" /> : null}
              <div className={cn("flex flex-col gap-2.5", v === "shots" && "tg-card-b")}>
                <h3 className="ld-h3 flex flex-wrap items-center gap-2.5">
                  {it.title}
                  {v !== "shots" ? <Chip settings={settings} status={it.status} /> : null}
                </h3>
                <p className="ld-small text-muted">{it.body}</p>
              </div>
              {it.code ? (
                // scrolls inside its card on a phone: a keyboard stop with a name (ACA-2823)
                <pre aria-label={it.codeLabel} className="tg-code" role="region" tabIndex={0}>
                  <code>{it.code}</code>
                </pre>
              ) : null}
              {it.checks?.length ? <Checks items={it.checks} /> : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
