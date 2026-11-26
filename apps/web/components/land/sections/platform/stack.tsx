/**
 * `platformStack` — "06 · Scale and platform" as a layered stack (ACA-2306, "Layered stack" in
 * docs/standards/ui.md 5g.2): full-width layers, one under the other, each with its name on the
 * reading-start side and its content on the end side. By kind: a tree of branches with its plan chip,
 * line and links; one prepared line of the Assistant with its draft chip (the brand's AI mark and one
 * mark-colour edge, never a glow); a row of providers with their approved marks (live connections
 * only, ACA-2284); and the base layer's linked cards. On a phone the name goes above the content.
 * Server component.
 *
 * Motion (5g.11): the layers rise 80 ms apart, once on view (the motion kit's stagger). Reduced
 * motion: still.
 */
import type { PlatformLayer, PlatformStackSection } from "@/lib/marketing/content";

import { Icon } from "../../brand/icon";
import { More, Section } from "../../kit/base";
import { motion } from "../../kit/motion";
import { ProviderTile, providerMarkFor } from "../../kit/provider";
import { SmartLink } from "../../util/smart-link";
import type { SectionProps } from "../types";
import { SplitHead } from "./overview";
import { Chip, Pill } from "./parts";

function LayerBody({ layer }: { layer: PlatformLayer }) {
  switch (layer.kind) {
    case "tree":
      return (
        <>
          <span aria-label={layer.treeLabel} className="pf-stk-tree" role="img">
            <b>{layer.root}</b>
            <span aria-hidden="true">
              {layer.leaves.map((l) => (
                <i key={l}>{l}</i>
              ))}
            </span>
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
            <Pill pill={layer.pill} />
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
            <div className={`pf-stk-body is-${l.kind}`}>
              <LayerBody layer={l} />
            </div>
          </li>
        ))}
      </ol>
    </Section>
  );
}
