/**
 * The parts all sixteen add-on pages share on purpose (PAGE-TYPES 19), so pages can be compared:
 * "What you need", "Price by plan", "Questions", "Related add-ons", and the generic body a page
 * shows while its own sections are not drawn. The price capsule and the sticky page navigation are
 * in ./hero. Every word comes from the document; every price from the price book (through it).
 */
import { Check, Minus } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

import type {
  AddOnFeaturesSection,
  AddOnNeedsSection,
  AddOnPricingSection,
  AddOnQuestionsSection,
  AddOnRelatedSection,
} from "@/src/constants/marketing/content";

import { Chip, Head, More, Picto, Status } from "../../../kit/base";
import { Faq } from "../../../kit/faq";
import { SiteLink } from "../../../kit/link";
import type { SectionProps } from "../../types";
import { tileIcon } from "./hero";

/** The head of a shared section: its label, its headline with the marked words. */
function AoHead({
  label,
  title,
  mark,
  id,
  lede,
}: {
  label?: string;
  title: string;
  mark?: string;
  id: string;
  lede?: string;
}) {
  return <Head eyebrow={label} id={id} lede={lede} mark={mark} title={title} />;
}

/* ─── What you need ─────────────────────────────────────────────────────────────────────── */

/** Three boxes: the plan (with the plans as chips), the steps, who can see what. */
export function AddOnNeeds({ section: s }: SectionProps<AddOnNeedsSection>) {
  const id = `${s._key}-h`;
  const boxes = 1 + (s.steps ? 1 : 0) + (s.third ? 1 : 0);
  return (
    <section aria-labelledby={id} className="ld-sec ao-sec" id={s.anchor ?? "need"}>
      <div className="ld-wrap">
        <AoHead id={id} label={s.label} mark={s.titleMark} title={s.title ?? ""} />
        <div className="ao-need" style={{ "--ao-n": boxes } as CSSProperties}>
          <div className="ao-bx">
            <h3 className="ao-bx-t">{s.plan.title}</h3>
            <p className="ao-bx-p">{s.plan.text}</p>
            {s.plans.length ? (
              <ul aria-label={s.plan.title} className="ao-chips">
                {s.plans.map((p) => (
                  <li key={p}>
                    <Chip>{p}</Chip>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          {s.steps ? (
            <div className="ao-bx">
              <h3 className="ao-bx-t">{s.steps.title}</h3>
              <ol className="ao-steps">
                {s.steps.items.map((it, i) => (
                  <li key={it.title}>
                    <b aria-hidden="true" className="ao-step-n">
                      {i + 1}
                    </b>
                    <b className="ao-step-t">{it.title}</b>
                    <span className="ao-step-d">{it.text}</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}
          {s.third ? (
            <div className="ao-bx">
              <h3 className="ao-bx-t">{s.third.title}</h3>
              <dl className="ao-can">
                {s.third.rows.map((r) => (
                  <div key={r.what}>
                    <dt>{r.what}</dt>
                    <dd>{r.who}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/* ─── Price by plan ─────────────────────────────────────────────────────────────────────── */

/** The price book's value for each plan, plans as columns; on the page's ground, in a card (canvas v4: only a page's own stage is a panel). */
export function AddOnPricing({ section: s }: SectionProps<AddOnPricingSection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ld-sec ao-sec ao-price" id={s.anchor ?? "pricing"}>
      <div className="ld-wrap">
        <AoHead id={id} label={s.label} mark={s.titleMark} title={s.title ?? ""} />
        {/* a scrolling region on a phone: focusable so a keyboard can scroll it */}
        <div
          aria-label={s.table.caption}
          className="ao-table-wrap ld-scroll-cue"
          role="region"
          tabIndex={0}
        >
          <table className="ld-compare ao-table">
            <caption className="sr-only">{s.table.caption}</caption>
            <thead>
              <tr>
                <th scope="col">
                  <span className="ao-corner">{s.table.corner}</span>
                </th>
                {s.table.columns.map((c) => (
                  <th key={c} scope="col">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.table.rows.map((r) => (
                <tr key={r.label}>
                  <th scope="row">{r.label}</th>
                  {r.cells.map((c, i) => (
                    <td key={`${r.label}-${i}`}>
                      {c.kind === "yes" ? (
                        <span className="ld-yes">
                          <Check aria-hidden="true" />
                          {c.text}
                        </span>
                      ) : c.kind === "no" ? (
                        <span className="ld-no">
                          <Minus aria-hidden="true" />
                          {c.text}
                        </span>
                      ) : (
                        <span className={cn(c.kind === "price" && "num")}>{c.text}</span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="ld-fine text-muted ao-note">{s.table.note}</p>
      </div>
    </section>
  );
}

/* ─── Questions ─────────────────────────────────────────────────────────────────────────── */

export function AddOnQuestions({ section: s }: SectionProps<AddOnQuestionsSection>) {
  const id = `${s._key}-h`;
  return (
    <section aria-labelledby={id} className="ld-sec ao-sec" id={s.anchor ?? "faq"}>
      <div className="ld-wrap">
        <AoHead id={id} label={s.label} mark={s.titleMark} title={s.title ?? ""} />
        <Faq className="ao-faq" group={`${s._key}-q`} items={s.items} />
      </div>
    </section>
  );
}

/* ─── Related add-ons ───────────────────────────────────────────────────────────────────── */

/** One card per related add-on: its tile, name, line and price, linking to its own page. */
export function AddOnRelated({ section: s, site }: SectionProps<AddOnRelatedSection>) {
  const id = `${s._key}-h`;
  const words = site.settings.land.status;
  return (
    <section aria-labelledby={id} className="ld-sec ao-sec ao-rel" id={s.anchor ?? "related"}>
      <div className="ld-wrap">
        <div className="ao-rel-head">
          <h2 className="ao-rel-h" id={id}>
            {s.title}
          </h2>
          <More href={s.all.href}>{s.all.label}</More>
        </div>
        <ul className="ao-rel-grid">
          {s.items.map((it) => (
            <li key={it.slug}>
              {/* states: styled by `.ao-rel-card` in src/styles/land/addons.css (hover, pressed, focus) */}
              <SiteLink className="ao-rel-card ld-press" href={`/pricing/add-ons/${it.slug}`}>
                <span aria-hidden="true" className="ao-rel-stage">
                  <Picto icon={tileIcon(it.slug)} size="lg" />
                </span>
                <span className="ao-rel-body">
                  <span className="ao-rel-top">
                    <b className="ao-rel-name">{it.name}</b>
                    {it.status === "coming" ? <Status kind="coming">{words.coming}</Status> : null}
                  </span>
                  <span className="ao-rel-p text-muted">{it.body}</span>
                  <span className="ao-rel-facts">
                    <span>{it.price}</span>
                    {it.needs ? <span className="text-muted">{it.needs}</span> : null}
                  </span>
                  <span className="ld-more">{s.how}</span>
                </span>
              </SiteLink>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ─── Generic body ──────────────────────────────────────────────────────────────────────── */

/** The words of a page whose own sections are not drawn yet: one row per feature. */
export function AddOnFeatures({ section: s }: SectionProps<AddOnFeaturesSection>) {
  return (
    <section className="ld-sec ao-sec" id={s.anchor ?? "how"}>
      <div className="ld-wrap ao-feat-list">
        {s.items.map((it) => (
          <div className="ao-feat" key={it.title}>
            <Head eyebrow={it.label} mark={it.titleMark} title={it.title} />
            <p className="ld-lead text-muted">{it.body}</p>
            {it.points.length ? (
              <ul className="ld-checks">
                {it.points.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            ) : null}
            {it.caption ? <p className="ld-small text-muted">{it.caption}</p> : null}
          </div>
        ))}
      </div>
    </section>
  );
}
