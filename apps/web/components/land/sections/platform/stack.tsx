/**
 * `platformStack` — "06 · Scale and platform" as the scale story (docs/standards/ui.md 5g.2 "Scale
 * story", owner 28 Nov: the layered stack "reads as a plain table"). One picture read top to bottom,
 * every part a surface with one edge on the page's ground, its name above it:
 *
 * 1. the organisation above its branches (board LandModuleBranchesP1): slanted connector bars down to
 *    three branch cards with their figures and the roll-up bar on the volt slab, summed here per
 *    currency (never converted; attendance weighted by athletes). Pressing a branch narrows the
 *    roll-up to it (`./scale-client`, an example picture: local state, back after 20 s);
 * 2. the Assistant's prepared line with the brand AI mark (never a sparkle), the "AI-generated" label
 *    and its draft chip, one mark-colour edge and no glow;
 * 3. the still rail of live integrations (ACA-2284): a real mark only where the repo ships one
 *    (kit/provider-marks.ts), else the name as a text mark, monochrome, with "Works with, not
 *    endorsed by";
 * 4. the trust trio as three linked surfaces.
 *
 * On a phone the parts stack and the branches become one column. Motion (5g.11): the parts rise
 * 80 ms apart, once on view (the motion kit's stagger); still under reduced motion. Server component.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { Locale } from "@/lib/i18n/locale";
import type { PlatformLayer, PlatformPill, PlatformStackSection } from "@/lib/marketing/content";

import { AiMark } from "../../brand/ai-mark";
import { More, Section } from "../../kit/base";
import { ExampleChoice } from "../../kit/example-controls";
import { ExamplePicture, PicturePress } from "../../kit/example-picture";
import { motion } from "../../kit/motion";
import { ProviderTile, providerMarkFor } from "../../kit/provider";
import { SmartLink } from "../../util/smart-link";
import type { SectionProps } from "../types";
import { SplitHead } from "./overview";
import { Chip } from "./parts";
import { ScaleTree, type ScaleBranchView } from "./scale-client";
import { figuresOf, rollUp } from "./scale-figures";

/** The draft chip of the Assistant's line as a control of the example: a press shows the note. */
function DraftChip({ pill }: { pill: PlatformPill }) {
  return (
    <PicturePress
      className={cn(
        pill.tone === "muted" ? "pf-cap" : "ld-st",
        pill.tone === "ok" && "ok",
        pill.tone === "new" && "new",
      )}
    >
      {pill.check ? <Check aria-hidden="true" /> : null}
      {pill.text}
    </PicturePress>
  );
}

function LayerBody({ layer, locale }: { layer: PlatformLayer; locale: Locale }) {
  switch (layer.kind) {
    case "tree":
      if (layer.branches?.length && layer.figureLabels && layer.allLabel) {
        const views: ScaleBranchView[] = layer.branches.map((b, i) => ({
          id: b._key ?? `b${i}`,
          name: b.name,
          place: b.place,
          figures: figuresOf({ ...b, collected: [b.collected] }, locale),
        }));
        const fl = layer.figureLabels;
        return (
          <>
            <span className="pf-org">
              <span className="pf-org-top">
                <span aria-hidden="true" className="pf-org-bars">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="flex min-w-0 flex-col">
                  <b>{layer.root}</b>
                  {layer.rootNote ? <span className="pf-cap">{layer.rootNote}</span> : null}
                </span>
                {layer.chip ? <Chip chip={layer.chip} /> : null}
              </span>
              <ScaleTree
                allLabel={layer.allLabel}
                branches={views}
                figureLabels={[fl.athletes, fl.attendance, fl.collected]}
                label={layer.treeLabel}
                totals={figuresOf(rollUp(layer.branches), locale)}
              />
              <span className="pf-cap pf-org-note">{layer.treeLabel}</span>
            </span>
            <span className="pf-stk-side">
              <span className="pf-p">{layer.body}</span>
              <span className="pf-stk-links">
                {layer.links.map((l) => (
                  <More key={l._key ?? l.href + l.label} href={l.href}>
                    {l.label}
                  </More>
                ))}
              </span>
            </span>
          </>
        );
      }
      return (
        <>
          <span className="pf-stk-tree">
            <b aria-hidden="true">{layer.root}</b>
            <ExampleChoice
              className="pf-stk-leaves"
              first=""
              label={layer.treeLabel}
              optionClassName="pf-stk-leaf"
              options={layer.leaves.map((l) => ({
                id: l,
                content: (
                  <>
                    <Check aria-hidden="true" className="pf-stk-tick" />
                    {l}
                  </>
                ),
              }))}
            />
          </span>
          <span className="pf-stk-side">
            {layer.chip ? <Chip chip={layer.chip} /> : null}
            <span className="pf-p">{layer.body}</span>
            <span className="pf-stk-links">
              {layer.links.map((l) => (
                <More key={l._key ?? l.href + l.label} href={l.href}>
                  {l.label}
                </More>
              ))}
            </span>
          </span>
        </>
      );
    case "ai":
      return (
        <>
          <span className="pf-stk-ai">
            <span aria-hidden="true" className="pf-stk-ai-mark">
              <AiMark />
            </span>
            {layer.aiLabel ? <span className="pf-stk-ai-label">{layer.aiLabel}</span> : null}
            <b>{layer.text}</b>
            <DraftChip pill={layer.pill} />
            <span className="pf-p">{layer.body}</span>
          </span>
          <More className="pf-stk-more" href={layer.link.href}>
            {layer.link.label}
          </More>
        </>
      );
    case "providers":
      return (
        <>
          <ul className="pf-stk-provs">
            {layer.providers.map((p) => {
              const mark = providerMarkFor(p.name);
              return (
                <li key={p._key ?? p.name} className={mark ? "pf-stk-prov" : "pf-stk-prov is-text"}>
                  {mark ? <ProviderTile entry={{ name: p.name, mark }} size="sm" /> : null}
                  <span>{p.name}</span>
                  {p.chip ? <Chip chip={p.chip} /> : null}
                </li>
              );
            })}
          </ul>
          <span className="pf-stk-rail-foot">
            {layer.note ? <span className="pf-cap">{layer.note}</span> : null}
            <More className="pf-stk-more" href={layer.link.href}>
              {layer.link.label}
            </More>
          </span>
        </>
      );
    case "links":
      return (
        <ul className="pf-stk-cards">
          {layer.cards.map((c) => (
            <li key={c._key ?? c.title}>
              <SmartLink className="pf-stk-card" href={c.href} icon={false}>
                <span className="pf-r4-h">
                  <b>{c.title}</b>
                  {c.chip ? <Chip chip={c.chip} /> : null}
                </span>
                <span className="pf-p">{c.body}</span>
              </SmartLink>
            </li>
          ))}
        </ul>
      );
  }
}

export function PlatformStack({ section, site }: SectionProps<PlatformStackSection>) {
  const id = section.anchor ?? section._key;
  const last = section.layers.length - 1;
  return (
    <Section bare head={false} id={id} kind="pf-sec" labelledBy={`${id}-heading`}>
      <SplitHead eyebrow={section.eyebrow} id={id} lede={section.lede} title={section.title} />
      <ol className="pf-stk" {...motion("stagger")}>
        {section.layers.map((l, i) => (
          <li
            key={l._key ?? l.label}
            className={`pf-stk-layer is-${l.kind}${i === 0 ? " is-top" : ""}${i === last ? " is-base" : ""}`}
          >
            <h3 className="pf-stk-name">{l.label}</h3>
            {l.kind === "tree" || l.kind === "ai" ? (
              <ExamplePicture className={`pf-stk-body is-${l.kind}`} label={l.label}>
                <LayerBody layer={l} locale={site.locale} />
              </ExamplePicture>
            ) : (
              <div className={`pf-stk-body is-${l.kind}`}>
                <LayerBody layer={l} locale={site.locale} />
              </div>
            )}
          </li>
        ))}
      </ol>
    </Section>
  );
}
