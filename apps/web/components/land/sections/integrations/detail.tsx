/**
 * A provider's page `/integrations/<slug>` (board LandIntegrationDetail, canvas v21-4, drawn for
 * QuickBooks): the provider header with its scene, the reading column beside the facts panel,
 * and three providers to look at next. Who the provider is (name, category, status, mark) comes
 * from the catalogue; the words from the page document.
 */
import { ArrowLeft, ArrowRight, CircleCheck, TriangleExclamation } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import Link from "@/components/land/kit/page-link";
import { notFound } from "next/navigation";

import type {
  IntegrationAlikeSection,
  IntegrationBodySection,
  IntegrationHeroSection,
} from "@/lib/marketing/content";

import { Checks, More } from "../../kit/base";
import { Actions, Cta } from "../../kit/cta";
import { Shot } from "../../kit/shot";
import type { SectionProps } from "../types";
import { integrationBySlug, type IntegrationEntry } from "./catalogue";
import {
  EntryStatus,
  MarkedHeading,
  ProviderCell,
  categoryName,
  entryWords,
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
          ) : (
            <ProviderStage entry={entry} words={words} />
          )}
        </div>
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
    <div aria-label={log.label} className="dt-log" role="img">
      <span className="dt-log-h">
        <ProviderTile entry={entry} size="sm" />
        <b>{log.title}</b>
        <EntryStatus entry={entry} words={words} />
      </span>
      <ul>
        {log.rows.map((r) => (
          <li key={r.record}>
            <span className="min-w-0">
              <b>{r.record}</b>
              <small>{r.what}</small>
            </span>
            <span className={cn("ld-st", r.tone)}>
              {r.tone === "ok" ? (
                <CircleCheck aria-hidden="true" />
              ) : (
                <TriangleExclamation aria-hidden="true" />
              )}
              {r.result}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Without a scene: the provider's card, large, in the pale tray. */
function ProviderStage({
  entry,
  words,
}: {
  entry: IntegrationEntry;
  words: ReturnType<typeof wordsOf>;
}) {
  const w = entryWords(words, entry.slug);
  return (
    <div className="ig-scene dt-stage">
      <div className="dt-stage-card">
        <span className="ig-cell-h">
          {entry.mark ? <ProviderTile entry={entry} size="lg" /> : null}
          <span className="min-w-0">
            <b>{entry.name}</b>
            <small>{categoryName(words, entry.category)}</small>
          </span>
        </span>
        <p>{w.blurb}</p>
        <span className="ig-cell-f">
          <EntryStatus entry={entry} words={words} />
          <small>{w.price}</small>
        </span>
      </div>
    </div>
  );
}

/** `integrationBody` — the reading column and the facts panel. */
export function IntegrationBody({ section, site }: SectionProps<IntegrationBodySection>) {
  const id = section.anchor ?? section._key;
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
              <Checks items={section.does.items} />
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
            <>
              <h3>{section.never.title}</h3>
              <Checks items={section.never.items} />
            </>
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
          <dl className="dt-facts">
            {section.side.facts.map((f) => (
              <div key={f.label}>
                <dt>{f.label}</dt>
                <dd>{f.value}</dd>
              </div>
            ))}
          </dl>
          <hr className="dt-rule" />
          {actions.map((a) => (
            // The hero holds the page's lime action; the side panel's are flat secondary buttons.
            <Cta key={a.href + a.label} block href={a.href} variant="secondary">
              {a.label}
            </Cta>
          ))}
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
