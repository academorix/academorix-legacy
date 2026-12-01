/**
 * A provider's page `/integrations/<slug>` (board LandIntegrationDetail, canvas v21-4, drawn for
 * QuickBooks): the provider header with its scene, the reading column beside the facts panel,
 * and three providers to look at next. Who the provider is (name, category, status, mark) comes
 * from the catalogue; the words from the page document.
 *
 * The hand-built pictures answer a press (ui.md "Frames"; `kit/example-picture`, local state only,
 * back as drawn after 20 s untouched): a row of the phone's sync log opens its detail (the record,
 * what was sent, the result with its mark) in a drawer over the log, and a sample card's buttons
 * show the example note. The posted record, the Connectors page drawn without a scene and the
 * captured shots have no control: they stay pictures (the captured ones answer through `Shot`).
 */
import {
  ArrowLeft,
  ArrowRight,
  CircleCheck,
  Clock,
  ShieldCheck,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "@/src/components/land/kit/page-link";
import { notFound } from "next/navigation";

import type {
  IntegrationAlikeSection,
  IntegrationBodySection,
  IntegrationGalleryCard,
  IntegrationHeroSection,
  IntegrationPreview,
} from "@/src/constants/marketing/content";

import { Checks, More } from "#components/land/kit/base";
import { Actions, Cta } from "#components/land/kit/cta";
import { ExampleRow } from "#components/land/kit/example-controls";
import { ExamplePicture, PicturePress } from "#components/land/kit/example-picture";
import { Shot } from "#components/land/kit/shot";
import type { SectionProps } from "../types";
import { integrationBySlug, type IntegrationEntry } from "./catalogue";
import {
  EntryStatus,
  MarkedHeading,
  ProviderCell,
  SlashLabel,
  categoryName,
  fill,
  variantFor,
  wordsOf,
} from "./parts";
import { ProviderTile } from "./provider-mark";

/** `integrationHero` — the provider header: who, what it does, the scene. */
export function IntegrationHero({ section, doc, site }: SectionProps<IntegrationHeroSection>) {
  const entry = integrationBySlug(section.provider);
  if (!entry) notFound();
  const words = wordsOf(doc);
  const id = section.anchor ?? section._key;
  const scene = section.scene;
  const actions = [section.primary, section.secondary].filter((a): a is NonNullable<typeof a> =>
    Boolean(a),
  );
  return (
    <section aria-labelledby={`${id}-heading`} className="ig-sec dt-hero" id={id}>
      <div className="ld-wrap">
        <Link className="dt-crumb" href={section.back.href}>
          <ArrowLeft aria-hidden="true" className="rtl:-scale-x-100" />
          {section.back.label}
        </Link>
        <div className="dt-hero-grid">
          <div className="flex min-w-0 flex-col items-start gap-6">
            <div className="dt-id">
              {entry.mark ? <ProviderTile entry={entry} size="xl" /> : null}
              <span className="min-w-0">
                <b>{entry.name}</b>
                <small>{section.kicker}</small>
              </span>
            </div>
            <MarkedHeading
              as="h1"
              className="ig-h1 dt-h1"
              id={`${id}-heading`}
              mark={section.titleMark}
              title={section.title}
            />
            <p className="ig-lead">{section.body}</p>
            <div className="flex flex-wrap gap-2">
              <EntryStatus entry={entry} words={words} />
              {section.chips.map((c) => (
                <span key={c} className="ld-st">
                  {c}
                </span>
              ))}
            </div>
            <Actions>
              {actions.map((a, i) => (
                <Cta key={a.href + a.label} href={a.href} size="lg" variant={variantFor(a.href, i)}>
                  {a.label}
                </Cta>
              ))}
            </Actions>
          </div>
          {scene ? (
            <div className="min-w-0">
              <div className="dt-scene">
                <span className="dt-badge">
                  <ProviderTile entry={entry} size="sm" />
                  {scene.badge}
                </span>
                <div className="dt-scene-shot">
                  <Shot
                    priority
                    caption={false}
                    shot={scene.shot}
                    sizes="(max-width: 899px) 92vw, 600px"
                    words={site.settings.land.status}
                  />
                </div>
                {scene.record ? (
                  <div aria-label={scene.record.label} className="dt-inv" role="img">
                    <span className="dt-inv-who">
                      <b>{scene.record.title}</b>
                      <small>{scene.record.number}</small>
                    </span>
                    {scene.record.lines.map((l) => (
                      <span key={l.label} className="dt-inv-ln">
                        <span>{l.label}</span>
                        <span className="tabular-nums">{l.amount}</span>
                      </span>
                    ))}
                    <span className="dt-inv-ln tot">
                      <span>{scene.record.totalLabel}</span>
                      <span className="tabular-nums">{scene.record.total}</span>
                    </span>
                    <span className="dt-inv-to">
                      <ProviderTile entry={entry} size="xs" />
                      <span>
                        <b>{scene.record.posted}</b>
                        <small>{scene.record.postedWhere}</small>
                      </span>
                    </span>
                  </div>
                ) : null}
              </div>
              {scene.log ? <SyncLog entry={entry} log={scene.log} words={words} /> : null}
            </div>
          ) : section.preview ? (
            <ConnectorPreview entry={entry} preview={section.preview} words={words} />
          ) : null}
        </div>
        {section.gallery?.items.length ? (
          <div className="dt-gal">
            <SlashLabel>{section.gallery.label}</SlashLabel>
            <ul className="dt-gal-row">
              {section.gallery.items.map((c) => (
                <li key={c.label}>
                  <SampleCard card={c} />
                  <p>{c.caption}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** The phone's version of the scene: the sync log as a list. */
function SyncLog({
  entry,
  log,
  words,
}: {
  entry: IntegrationEntry;
  log: NonNullable<NonNullable<IntegrationHeroSection["scene"]>["log"]>;
  words: ReturnType<typeof wordsOf>;
}) {
  return (
    <ExamplePicture className="dt-log" label={log.label}>
      <span className="dt-log-h">
        <ProviderTile entry={entry} size="sm" />
        <b>{log.title}</b>
        <EntryStatus entry={entry} words={words} />
      </span>
      <ul>
        {log.rows.map((r) => {
          const chip = (
            <span className={cn("ld-st", r.tone)}>
              {r.tone === "ok" ? (
                <CircleCheck aria-hidden="true" />
              ) : (
                <TriangleExclamation aria-hidden="true" />
              )}
              {r.result}
            </span>
          );
          return (
            <li key={r.record} className="relative">
              <span className="min-w-0">
                <b>{r.record}</b>
                <small>{r.what}</small>
              </span>
              {chip}
              {/* the whole row is the press: a button over it, named by its record */}
              <ExampleRow
                className="absolute inset-0"
                detail={
                  <span className="flex flex-col items-start gap-2">
                    <span className="text-muted">{r.what}</span>
                    {chip}
                  </span>
                }
                title={r.record}
              >
                {null}
              </ExampleRow>
            </li>
          );
        })}
      </ul>
    </ExamplePicture>
  );
}

/**
 * Without a board scene: the provider's own Connectors page in the console (the look of the
 * captured `connector-footbar` screen), drawn from the page document's words.
 */
function ConnectorPreview({
  entry,
  preview,
  words,
}: {
  entry: IntegrationEntry;
  preview: IntegrationPreview;
  words: ReturnType<typeof wordsOf>;
}) {
  const live = entry.status === "live";
  return (
    <div className="ig-scene dt-pv-tray">
      <div aria-label={fill(preview.label, { name: entry.name })} className="dt-pv" role="img">
        <span className="dt-pv-bar">
          {preview.crumb} · {categoryName(words, entry.category)}
        </span>
        <div className="dt-pv-body">
          <span className="dt-pv-h">
            {entry.mark ? <ProviderTile entry={entry} size="sm" /> : null}
            <b>{entry.name}</b>
            <span className={cn("ld-st", live ? "ok" : "coming")}>
              {live ? <CircleCheck aria-hidden="true" /> : <Clock aria-hidden="true" />}
              {preview.state}
            </span>
          </span>
          <div className={cn("dt-pv-cards", preview.cards.length < 2 && "one")}>
            {preview.cards.map((c) => (
              <div key={c.title} className="dt-pv-card">
                <b>{c.title}</b>
                <ul>
                  {c.items.map((i) => (
                    <li key={i}>
                      <CircleCheck aria-hidden="true" />
                      {i}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {preview.foot ? (
            <div className="dt-pv-card">
              <b>{preview.foot.title}</b>
              <dl>
                {preview.foot.rows.map((r) => (
                  <div key={r.label}>
                    <dt>{r.label}</dt>
                    <dd>{r.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}
          {preview.note ? <p className="dt-pv-note">{preview.note}</p> : null}
        </div>
      </div>
    </div>
  );
}

const CHIP_ICON = { ok: CircleCheck, wait: Clock, warn: TriangleExclamation } as const;
const CHIP_TONE = { ok: "ok", wait: "new", warn: "warn" } as const;

/** One small sample screen of the row under the header. */
function SampleCard({ card }: { card: IntegrationGalleryCard }) {
  const Icon = card.chip ? CHIP_ICON[card.chip.tone] : null;
  return (
    <div className="dt-gal-tray">
      <ExamplePicture className="dt-gal-card" label={card.label}>
        <span className="dt-gal-h">
          <span className="min-w-0">
            <b>{card.head}</b>
            {card.sub ? <small>{card.sub}</small> : null}
          </span>
          {card.chip && Icon ? (
            <span className={cn("ld-st", CHIP_TONE[card.chip.tone])}>
              <Icon aria-hidden="true" />
              {card.chip.label}
            </span>
          ) : null}
        </span>
        {card.amount ? <span className="dt-gal-amt tabular-nums">{card.amount}</span> : null}
        {card.rows?.map((r) => (
          <span key={r.label} className="dt-gal-ln">
            <span>{r.label}</span>
            <b className="tabular-nums">{r.value}</b>
          </span>
        ))}
        {card.note ? <small className="dt-gal-note">{card.note}</small> : null}
        {card.buttons?.map((b, i) => (
          <PicturePress key={b} className={cn("dt-gal-btn", i === 0 && "solid")}>
            {b}
          </PicturePress>
        ))}
      </ExamplePicture>
    </div>
  );
}

/** `integrationBody` — the reading column and the facts panel. */
export function IntegrationBody({ section, doc, site }: SectionProps<IntegrationBodySection>) {
  const id = section.anchor ?? section._key;
  const words = wordsOf(doc);
  const entry = section.provider ? (integrationBySlug(section.provider) ?? null) : null;
  const actions = [section.side.primary, section.side.secondary].filter(
    (a): a is NonNullable<typeof a> => Boolean(a),
  );
  return (
    <section aria-labelledby={`${id}-heading`} className="ig-sec dt-body" id={id}>
      <div className="ld-wrap dt-main">
        <div className="dt-prose">
          <h2 id={`${id}-heading`}>{section.title}</h2>
          {section.paragraphs.map((p) => (
            <p key={p.text} className={cn(p.muted && "m")}>
              {p.text}
            </p>
          ))}
          {section.does ? (
            <>
              <h3>{section.does.title}</h3>
              <ul className="dt-does">
                {section.does.items.map((d) => (
                  <li key={d}>
                    <CircleCheck aria-hidden="true" />
                    {d}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {section.sync ? (
            <>
              <h3>{section.sync.title}</h3>
              <table aria-label={section.sync.label} className="dt-sync">
                <thead>
                  <tr>
                    <th scope="col">{section.sync.columns[0]}</th>
                    <th aria-hidden="true" />
                    <th scope="col">{section.sync.columns[1]}</th>
                    <th scope="col">{section.sync.columns[2]}</th>
                  </tr>
                </thead>
                <tbody>
                  {section.sync.rows.map((r) => (
                    <tr key={r.from}>
                      <th scope="row">{r.from}</th>
                      <td aria-hidden="true">
                        <ArrowRight className="rtl:-scale-x-100" />
                      </td>
                      <td>{r.to}</td>
                      <td>{r.when}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : null}
          {section.never ? (
            <div className="dt-sees">
              <h3>
                <ShieldCheck aria-hidden="true" />
                {section.never.title}
              </h3>
              <Checks items={section.never.items} />
            </div>
          ) : null}
          {section.shot ? (
            <Shot
              className="dt-shot"
              shot={section.shot}
              sizes="(max-width: 899px) 92vw, 680px"
              words={site.settings.land.status}
            />
          ) : null}
          {section.steps ? (
            <>
              <h3>{section.steps.title}</h3>
              <ol className="dt-steps">
                {section.steps.items.map((s, i) => (
                  <li key={s.title}>
                    <span aria-hidden="true" className="n">
                      {i + 1}
                    </span>
                    <b>{s.title}</b>
                    <span className="d">{s.body}</span>
                  </li>
                ))}
              </ol>
            </>
          ) : null}
          {section.pricing ? (
            <>
              <h3>{section.pricing.title}</h3>
              <p className="m">{section.pricing.lede}</p>
              <ul className="dt-plans">
                {section.pricing.plans.map((p) => (
                  <li key={p.label}>
                    <small>{p.label}</small>
                    <b className="tabular-nums">{p.value}</b>
                    <span>{p.body}</span>
                  </li>
                ))}
              </ul>
              {section.pricing.note ? <p className="dt-fine">{section.pricing.note}</p> : null}
            </>
          ) : null}
          {section.faq ? (
            <>
              <h3>{section.faq.title}</h3>
              <dl className="dt-faq">
                {section.faq.items.map((f) => (
                  <div key={f.q}>
                    <dt>{f.q}</dt>
                    <dd>{f.a}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : null}
        </div>
        <aside aria-label={section.side.label} className="dt-side">
          {entry ? (
            <div className="dt-sum">
              <span className="dt-sum-h">
                {entry.mark ? <ProviderTile entry={entry} size="sm" /> : null}
                <span className="min-w-0">
                  <b>{entry.name}</b>
                  <small>{words?.by}</small>
                </span>
              </span>
              <span className="flex flex-wrap items-center justify-between gap-2">
                <EntryStatus entry={entry} words={words} />
                {section.side.price ? <b className="dt-sum-p">{section.side.price}</b> : null}
              </span>
            </div>
          ) : null}
          {actions.map((a) => (
            // The hero holds the page's lime action; the side panel's are flat secondary buttons.
            <Cta key={a.href + a.label} block href={a.href} variant="secondary">
              {a.label}
            </Cta>
          ))}
          {section.side.link ? (
            <More className="self-center" href={section.side.link.href}>
              {section.side.link.label}
            </More>
          ) : null}
          <hr className="dt-rule" />
          <dl className="dt-facts">
            {section.side.facts.map((f) => (
              <div key={f.label}>
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
        </aside>
      </div>
    </section>
  );
}

/** `integrationAlike` — three providers to look at next. */
export function IntegrationAlike({ section, doc }: SectionProps<IntegrationAlikeSection>) {
  const words = wordsOf(doc);
  const id = section.anchor ?? section._key;
  const entries = section.providers
    .map((s) => integrationBySlug(s))
    .filter((e): e is IntegrationEntry => Boolean(e));
  return (
    <section aria-labelledby={`${id}-heading`} className="ig-sec" id={id}>
      <div className="ld-wrap">
        <div className="dt-ahead">
          <h2 id={`${id}-heading`}>{section.title}</h2>
          <More href={section.link.href}>{section.link.label}</More>
        </div>
        <div className="dt-alike">
          {entries.map((e) => (
            <ProviderCell key={e.slug} entry={e} words={words} />
          ))}
        </div>
      </div>
    </section>
  );
}
