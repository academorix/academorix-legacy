/**
 * `platformStack` — "06 · Scale and platform" as a layered stack (ACA-2306, "Layered stack" in
 * apps/academorix/help/src/internal/standards/ui.md 5g.2): full-width layers, one under the other, each with its name on the
 * reading-start side and its content on the end side. By kind: a tree of branches with its plan chip,
 * line and links; one prepared line of the Assistant with its draft chip (the brand's AI mark and one
 * mark-colour edge, never a glow); a row of providers with their approved marks (live connections
 * only, ACA-2284); and the base layer's linked cards. On a phone the name goes above the content.
 * Server component.
 *
 * The tree and the Assistant's line answer a press (ui.md "Frames", ACA-2302; local state only, back
 * as drawn after 20 s untouched, kit/example-picture): the branches are a choice (a radio group, the
 * chosen one tinted with a tick), and the draft chip answers with the example note. The providers'
 * marks and their status chips are content, and the base layer's cards are real links.
 *
 * Motion (5g.11): the layers rise 80 ms apart, once on view (the motion kit's stagger). Reduced
 * motion: still.
 */
import { Check } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type {
  PlatformLayer,
  PlatformPill,
  PlatformStackSection,
} from "@/src/constants/marketing/content";

import { Icon } from "#components/land/brand/icon";
import { More, Section } from "#components/land/kit/base";
import { ExampleChoice } from "#components/land/kit/example-controls";
import { ExamplePicture, PicturePress } from "#components/land/kit/example-picture";
import { motion } from "#components/land/kit/motion";
import { ProviderTile, providerMarkFor } from "#components/land/kit/provider";
import { SmartLink } from "#components/land/util/smart-link";
import type { SectionProps } from "../types";
import { SplitHead } from "./overview";
import { Chip } from "./parts";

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

function LayerBody({ layer }: { layer: PlatformLayer }) {
  switch (layer.kind) {
    case "tree":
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
              <Icon name="sparkles" />
            </span>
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
            {layer.providers.map((p) => (
              <li key={p._key ?? p.name} className="pf-stk-prov">
                <ProviderTile entry={{ name: p.name, mark: providerMarkFor(p.name) }} size="sm" />
                <span>{p.name}</span>
                {p.chip ? <Chip chip={p.chip} /> : null}
              </li>
            ))}
          </ul>
          <More className="pf-stk-more" href={layer.link.href}>
            {layer.link.label}
          </More>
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

export function PlatformStack({ section }: SectionProps<PlatformStackSection>) {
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
                <LayerBody layer={l} />
              </ExamplePicture>
            ) : (
              <div className={`pf-stk-body is-${l.kind}`}>
                <LayerBody layer={l} />
              </div>
            )}
          </li>
        ))}
      </ol>
    </Section>
  );
}
