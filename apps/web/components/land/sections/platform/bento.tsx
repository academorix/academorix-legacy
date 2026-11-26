/**
 * `platformBento` — "02 · Money" as a bento (ACA-2306, "Bento" in docs/standards/ui.md 5g.2): the
 * band's head, then a grid of tiles, 4 columns wide, 2 on a tablet, 1 on a phone. Every tile is one
 * capability with a real sample under its words: the site's one kanban (an invoice that moved from
 * Due to Paid), a chart, masked payroll rows, a figure, the shop's captured catalogue with priced
 * articles. Never an empty block. Server component.
 *
 * A tile is one card link, except a tile whose sample has controls of its own (the kanban's column
 * tabs on a phone): that one is a card with its title and an arrow link at its foot, so no control
 * sits inside a link.
 *
 * Motion (5g.11): one main move, the invoice gliding to Paid once on view (the kanban's own island;
 * none on a phone or under reduced motion); the chart's bars rise once. Nothing loops.
 */
import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import type { Locale } from "@/lib/i18n/locale";
import type { PlatformBentoSection, PlatformBentoTile } from "@/lib/marketing/content";

import { More, MoreLabel, Section } from "../../kit/base";
import { Kanban } from "../../kit/kanban";
import { Roll, motion } from "../../kit/motion";
import { SmartLink } from "../../util/smart-link";
import { ShotScreen } from "../home/shot-parts";
import type { SectionProps } from "../types";
import { SplitHead } from "./overview";
import { Chip, Moment, Pill, Tile, formatAmount } from "./parts";

/** What the tile draws under its words. */
function Visual({
  tile,
  uid,
  locale,
}: {
  tile: PlatformBentoTile;
  uid: string;
  locale: Locale;
}): ReactNode {
  const v = tile.visual;
  if (!v) return null;
  switch (v.kind) {
    case "board":
      return <Kanban board={v.board} className="pf-bt-board" uid={uid} variant="tray" />;
    case "moment":
      return (
        <span className="pf-bt-moment">
          <Moment locale={locale} moment={v.moment} />
        </span>
      );
    case "figure":
      return (
        <span className="pf-bt-fig">
          <Roll value={v.value} />
        </span>
      );
    case "shop":
      return (
        <span className="pf-bt-shop">
          <span className="pf-lines">
            {v.items.map((it) => (
              <span key={it._key ?? it.name} className="pf-line">
                <span className="min-w-0">{it.name}</span>
                <span className="pf-bt-price">
                  <b className="pf-amt">{formatAmount(it.price)}</b>
                  {it.note ? <span className="pf-cap"> · {it.note}</span> : null}
                </span>
              </span>
            ))}
          </span>
        </span>
      );
  }
}

/** The captured shop screen of a `shop` tile, on its own side of the tile. */
function ShopShot({ tile }: { tile: PlatformBentoTile }) {
  if (tile.visual?.kind !== "shop") return null;
  return (
    <span className="pf-bt-shot">
      <ShotScreen shot={tile.visual.shot} sizes="(max-width: 899px) 100vw, 520px" />
    </span>
  );
}

function BentoTile({
  tile,
  more,
  uid,
  locale,
}: {
  tile: PlatformBentoTile;
  more: string;
  uid: string;
  locale: Locale;
}) {
  const boxed = tile.visual?.kind === "board";
  const shop = tile.visual?.kind === "shop";
  const words = (
    <>
      <span className="pf-bt-h">
        <span className="pf-bt-tt">
          {tile.icon ? <Tile icon={tile.icon} small /> : null}
          <h3 className="pf-t">{tile.title}</h3>
        </span>
        {tile.chip ? <Chip chip={tile.chip} /> : null}
        {tile.tag ? <Pill pill={tile.tag} /> : null}
      </span>
      {tile.visual?.kind === "figure" ? <Visual locale={locale} tile={tile} uid={uid} /> : null}
      {tile.body ? <p className="pf-p">{tile.body}</p> : null}
    </>
  );
  const body =
    tile.visual && tile.visual.kind !== "figure" ? (
      <Visual locale={locale} tile={tile} uid={uid} />
    ) : null;
  const className = cn("ld-feat pf-bt", `is-${tile.layout}`, shop && "is-shop");

  if (boxed) {
    return (
      <li className={cn("pf-bli", `is-${tile.layout}`)}>
        <div className={className}>
          {words}
          {body}
          <More className="pf-more" href={tile.href}>
            {more}
          </More>
        </div>
      </li>
    );
  }
  return (
    <li className={cn("pf-bli", `is-${tile.layout}`)}>
      <SmartLink className={className} href={tile.href} icon={false}>
        <span className="pf-bt-main">
          {words}
          {body}
          <MoreLabel className="pf-more">{more}</MoreLabel>
        </span>
        <ShopShot tile={tile} />
      </SmartLink>
    </li>
  );
}

export function PlatformBento({ section, site }: SectionProps<PlatformBentoSection>) {
  const id = section.anchor ?? section._key;
  return (
    <Section bare head={false} id={id} kind="pf-sec" labelledBy={`${id}-heading`}>
      <SplitHead eyebrow={section.eyebrow} id={id} lede={section.lede} title={section.title} />
      <ul className="pf-bento" {...motion("stagger")}>
        {section.tiles.map((t, i) => (
          <BentoTile
            key={t._key ?? t.title}
            locale={site.locale}
            more={section.moreLabel}
            tile={t}
            uid={`${id}-${t._key ?? i}`}
          />
        ))}
      </ul>
    </Section>
  );
}
