/**
 * The parts of the Apps store's pages (ACA-2603; apps/academorix/docs/src/internal/standards/ui.md "Apps store patterns";
 * boards AppsStoreHome, AppsStoreIcons): the app card, the works-with line, the per-plan facts, the
 * category card, the spotlight with its product fragment, and the hero's sample "Your apps" panel
 * with its toast. Server components with the store's classes (`as-*`, styles/land/apps-store.css)
 * and theme tokens only; every word and fact is handed in by the page, which reads the content and
 * the catalogue.
 */
import {
  Check,
  ChevronRight,
  Comment,
  Eye,
  Key,
  Link as LinkIcon,
  Lock,
  Receipt,
  ShieldCheck,
  Tag,
} from "@gravity-ui/icons";
import type { BrandIllustrationName } from "@academorix/brand/illustrations";
import { Link } from "@heroui/react";
import { cn } from "@heroui/styles";
import type { ComponentType, ReactNode, SVGProps } from "react";

import { BrandIllustration } from "@/src/components/site/spot-illustration";
import type {
  AppsStoreCategoryKey,
  AppsStoreFragment,
  AppsStoreMessageFragment,
  AppsStoreRuleIcon,
} from "@/src/constants/marketing/content";

import { AoCrest } from "../addons/brand/crest";
import { Chip, Eyebrow, MoreLabel } from "../../kit/base";
import { Roll } from "../../kit/motion";

/* ---------------------------------------------------------------------------------- facts */

/** The icon of each fact a card can state (ui.md: tag, link, check, lock). */
export const FACT_ICON: Record<
  "price" | "free" | "included" | "needs",
  ComponentType<SVGProps<SVGSVGElement>>
> = {
  price: Tag,
  free: LinkIcon,
  included: Check,
  needs: Lock,
};

/** A fact chip; a price rolls into place once on entry (checklist C1), settled under reduced motion. */
export function FactChip({
  icon,
  text,
  roll,
}: {
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  text: string;
  roll?: boolean;
}) {
  return <Chip icon={icon}>{roll ? <Roll value={text} /> : text}</Chip>;
}

/** One plan's version of a part: its words (to tell versions apart) and what it draws. */
export interface PlanVariant {
  plan: string;
  /** The version's text; two plans with the same text draw one version. */
  text: string;
  node: ReactNode;
}

/**
 * A part that differs by plan: every plan's version is drawn, and the stylesheet shows only the
 * chosen plan's (`data-plan` under `data-store-plan`, ./plan.tsx). The same words on every plan are
 * drawn once.
 */
export function PlanVariants({ variants }: { variants: readonly PlanVariant[] }) {
  const first = variants[0];
  if (!first) return null;
  if (variants.every((v) => v.text === first.text)) return first.node;
  return (
    <>
      {variants.map((v) => (
        <span className="as-plan" data-plan={v.plan} key={v.plan}>
          {v.node}
        </span>
      ))}
    </>
  );
}

/* ----------------------------------------------------------------------------- works with */

export interface StorePartnerView {
  key: string;
  name: string;
  /** The partner's mark (`ProviderTile`), or null: the name stands alone. */
  mark: ReactNode;
  /** The Coming chip of a partner that is not live yet. */
  status?: ReactNode;
}

/** "Works with" and each partner: its own mark and its product name (ui.md "Works-with item"). */
export function WorksWith({
  label,
  partners,
  className,
}: {
  label: string;
  partners: readonly StorePartnerView[];
  className?: string;
}) {
  if (partners.length === 0) return null;
  return (
    <p className={cn("as-works", className)}>
      <span className="as-works-l">{label}</span>
      {partners.map((p) => (
        <span className="as-partner" key={p.key}>
          {p.mark}
          <span>{p.name}</span>
          {p.status}
        </span>
      ))}
    </p>
  );
}

/* ------------------------------------------------------------------------------- app card */

/**
 * The store app card (ui.md "Store app card and spotlight"): the tile or the partner's mark, the
 * name and its maker, a status chip only when the app is not Live, one line, the fact chip for the
 * chosen plan and the works-with line. Never a rating, a "popular" label or an install count.
 *
 * With `href` (the app's page, ACA-2605) the whole card is one link with "See <app>" (`more`) at its
 * foot; a card that carries an Install (`foot`) keeps the Install as its own link and its name links
 * to the page instead, so no link sits inside another.
 */
export function StoreCard({
  tile,
  name,
  by,
  status,
  tagline,
  facts,
  worksWith,
  foot,
  href,
  more,
}: {
  tile: ReactNode;
  name: string;
  by?: string;
  status?: ReactNode;
  tagline: string;
  facts?: ReactNode;
  worksWith?: ReactNode;
  /** The Install hand-off of a priced add-on (ACA-2606), per plan. */
  foot?: ReactNode;
  /** The app's page, when it has one. */
  href?: string;
  /** Inside a card that is a link: "See <app>". */
  more?: string;
}) {
  const whole = href !== undefined && !foot;
  const body = (
    <>
      <div className="as-card-top">
        {tile}
        <div className="as-card-name">
          <h3 className="as-card-t">
            {href && foot ? (
              // states: a HeroUI Link, which carries its own hover, press and focus ring
              <Link className="as-card-name-link" href={href}>
                {name}
              </Link>
            ) : (
              name
            )}
          </h3>
          {by ? <p className="as-card-by">{by}</p> : null}
        </div>
        {status ? <span className="as-card-st">{status}</span> : null}
      </div>
      <p className="as-card-line">{tagline}</p>
      {facts ? <div className="as-card-facts">{facts}</div> : null}
      {worksWith}
      {foot ? <div className="as-card-foot">{foot}</div> : null}
      {whole && more ? <MoreLabel className="as-card-more">{more}</MoreLabel> : null}
    </>
  );
  if (whole)
    return (
      // states: a HeroUI Link; the card's hover and focus ring are .as-card-link's (apps-store.css)
      <Link className="as-card as-card-link" href={href}>
        {body}
      </Link>
    );
  return <article className="as-card">{body}</article>;
}

/* --------------------------------------------------------------------------- category card */

/** Each store category's brand illustration (the board's banners). */
export const CATEGORY_ILLUSTRATION: Record<AppsStoreCategoryKey, BrandIllustrationName> = {
  grow: "goal",
  money: "fees",
  brand: "branding",
  reach: "notifications",
  pitch: "sports",
  developers: "structure",
  room: "academy",
};

/**
 * A category card: the category's brand illustration on the illustration panel, its name, how many
 * apps the store lists there and up to four of their tiles. With `href` the whole card is one link
 * to the category's page (ACA-2604).
 */
export function CategoryCard({
  art,
  name,
  count,
  tiles,
  href,
}: {
  art: ReactNode;
  name: string;
  count: string;
  tiles: ReactNode;
  href?: string;
}) {
  const body = (
    <>
      <div aria-hidden="true" className="as-cat-art">
        {art}
      </div>
      <div className="as-cat-body">
        <h3 className="as-cat-t">{name}</h3>
        <p className="as-cat-n">{count}</p>
        {tiles ? <div className="as-cat-tiles">{tiles}</div> : null}
      </div>
    </>
  );
  if (!href) return <article className="as-cat">{body}</article>;
  return (
    // states: a HeroUI Link; the card's hover and focus ring are .as-cat-link's (apps-store.css)
    <Link className="as-cat as-cat-link" href={href}>
      {body}
    </Link>
  );
}

/** The category banner's drawing. */
export function CategoryArt({ name }: { name: BrandIllustrationName }) {
  return <BrandIllustration className="as-cat-ill" name={name} />;
}

/* ------------------------------------------------------------------------------- fragments */

/**
 * A spotlight's product fragment (sample words, one ring, no shadow): a browser window (`address`)
 * or a console panel (`sender`). A picture of the product that does nothing, so it is hidden from
 * assistive technology; the spotlight's words say what it shows.
 */
export function StoreFragment({
  fragment,
  badge,
}: {
  fragment: AppsStoreFragment;
  /** Draws a badge in the store's status look ("Verified", "On", "Approved"). */
  badge: (word: string) => ReactNode;
}) {
  if (fragment.kind === "address") {
    return (
      <div aria-hidden="true" className="as-frag">
        <div className="as-frag-bar">
          <span className="as-frag-dots">
            <i />
            <i />
            <i />
          </span>
          <span className="as-frag-url">
            <Lock />
            {fragment.head}
          </span>
        </div>
        <div className="as-frag-row as-frag-first">
          <span className="as-frag-strong">{fragment.title}</span>
          {badge(fragment.badge)}
        </div>
        <p className="as-frag-label">{fragment.listLabel}</p>
        {fragment.rows.map((r) => (
          <div className="as-frag-row as-frag-slot" key={r._key ?? `${r.time}-${r.text}`}>
            <span className="as-frag-time">{r.time}</span>
            <span className="as-frag-text">{r.text}</span>
          </div>
        ))}
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="as-frag">
      <div className="as-frag-row as-frag-head">
        <span className="as-frag-strong">{fragment.head}</span>
        {badge(fragment.badge)}
      </div>
      <div className="as-frag-row">
        <span className="flex min-w-0 flex-col">
          <span className="as-frag-strong">{fragment.title}</span>
          {fragment.note ? <span className="as-frag-note">{fragment.note}</span> : null}
        </span>
        {fragment.action ? <span className="as-frag-action">{fragment.action}</span> : null}
      </div>
      {fragment.field ? (
        <div className="as-frag-row">
          <span className="flex min-w-0 flex-col">
            <span className="as-frag-strong">{fragment.field.label}</span>
            <span className="as-frag-note">{fragment.field.value}</span>
          </span>
          {badge(fragment.field.badge)}
        </div>
      ) : null}
      <p className="as-frag-label">{fragment.listLabel}</p>
      {fragment.rows.map((r) => (
        <div className="as-frag-msg" key={r._key ?? `${r.time}-${r.text}`}>
          <span className="as-frag-msg-head">
            <span className="as-frag-strong">{r.strong}</span>
            <span className="as-frag-time">{r.time}</span>
          </span>
          <span className="as-frag-text">{r.text}</span>
        </div>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------------------ spotlight */

/**
 * A spotlight (ui.md "Store app card and spotlight"): the photo band of a named adult with the
 * product fragment at the inline end, then the eyebrow, the title, one paragraph, the app line and
 * the works-with line.
 */
export function Spotlight({
  photo,
  fragment,
  eyebrow,
  title,
  body,
  app,
  worksWith,
}: {
  photo: ReactNode;
  fragment: ReactNode;
  eyebrow: string;
  title: string;
  body: string;
  /** The app's tile, name and fact. */
  app: { tile: ReactNode; name: string; fact: ReactNode };
  worksWith: ReactNode;
}) {
  return (
    <article className="as-spot">
      <div className="as-spot-pic">
        {photo}
        <div className="as-spot-frag">{fragment}</div>
      </div>
      <div className="as-spot-body">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h3 className="as-spot-t">{title}</h3>
        <p className="as-spot-p">{body}</p>
        <div className="as-spot-app">
          {app.tile}
          <span className="flex min-w-0 flex-col">
            <span className="as-spot-name">{app.name}</span>
            {app.fact ? <span className="as-spot-fact">{app.fact}</span> : null}
          </span>
        </div>
        {worksWith}
      </div>
    </article>
  );
}

/* --------------------------------------------------------------------------- hero fragment */

export interface SampleRowView {
  key: string;
  tile: ReactNode;
  name: string;
  detail: string;
  /** The price or "Free". */
  price: string;
  state: string;
  /** "added" draws the lime row and the plus mark; the others a tick. */
  added: boolean;
}

/**
 * The hero's sample "Your apps" panel (board AppsStoreHome, on the picture): a breadcrumb, the title
 * and the billing line, then each sample row with its tile, name, detail, price and state. A
 * picture of the console with sample data, so it is hidden from assistive technology; the caption
 * under the picture says so in words.
 */
export function SamplePanel({
  crumb,
  title,
  billed,
  rows,
}: {
  crumb: string;
  title: string;
  billed: string;
  rows: readonly SampleRowView[];
}) {
  return (
    <div aria-hidden="true" className="as-panel">
      <p className="as-panel-crumb">
        <span>{crumb}</span>
        <ChevronRight aria-hidden="true" className="as-panel-sep rtl:-scale-x-100" />
        <span className="as-frag-strong">{title}</span>
      </p>
      <div className="as-panel-head">
        <span className="as-panel-t">{title}</span>
        <span className="as-panel-billed">{billed}</span>
      </div>
      {rows.map((r) => (
        <div className={cn("as-panel-row", r.added && "is-added")} key={r.key}>
          {r.tile}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="as-frag-strong">{r.name}</span>
            <span className="as-frag-note truncate">{r.detail}</span>
          </span>
          <span className="as-panel-price">{r.price}</span>
          <span className="as-panel-state">
            {r.added ? <span aria-hidden="true">+</span> : <Check />}
            {r.state}
          </span>
        </div>
      ))}
    </div>
  );
}

/** The toast on the hero's picture: the last sample app was added and is on the next invoice. */
export function SampleToast({ title, line }: { title: string; line: string }) {
  return (
    <div aria-hidden="true" className="as-toast">
      <span className="as-toast-mark">
        <Check />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="as-frag-strong">{title}</span>
        <span className="as-frag-note">{line}</span>
      </span>
    </div>
  );
}

/* --------------------------------------------------------------------- the category page */

/**
 * A card's stage on the category page (board AppsStoreCategory): sample words drawn as what a family
 * receives (an email, a text, a chat message), one ring, cut at the card's edge. A picture of the
 * product that does nothing, so it is hidden from assistive technology; the card says what it is.
 */
export function StageFragment({ fragment }: { fragment: AppsStoreMessageFragment }) {
  return (
    <div aria-hidden="true" className="as-stage">
      <div className="as-frag as-stage-frag">
        <div className="as-msg">
          <div className="as-msg-head">
            <span className="as-msg-av">
              {fragment.kind === "text" ? <Comment /> : <AoCrest size={20} />}
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="as-msg-from">{fragment.from}</span>
              <span className={cn("as-msg-via", fragment.kind === "chat" && "is-verified")}>
                {fragment.kind === "chat" ? <Check /> : null}
                {fragment.via}
              </span>
            </span>
            <span className="as-msg-time">{fragment.time}</span>
          </div>
          {fragment.kind === "email" ? (
            <>
              {fragment.subject ? <span className="as-msg-subj">{fragment.subject}</span> : null}
              <span className="as-msg-prev">{fragment.body}</span>
              {fragment.badge ? (
                <span className="as-msg-badge">
                  <Check />
                  {fragment.badge}
                </span>
              ) : null}
            </>
          ) : (
            <span className="as-msg-bubble">{fragment.body}</span>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * A row card ("Also useful", board AppsStoreCategory): the tile at 48 or the partner's mark, then the
 * name with its status chip when not Live, one line, the fact chip and the works-with line.
 */
export function StoreRowCard({
  tile,
  name,
  status,
  tagline,
  facts,
  worksWith,
  href,
  more,
}: {
  tile: ReactNode;
  name: string;
  status?: ReactNode;
  tagline: string;
  facts?: ReactNode;
  worksWith?: ReactNode;
  /** The app's page (ACA-2605): the whole row card is then one link. */
  href?: string;
  /** Inside a row card that is a link: "See <app>". */
  more?: string;
}) {
  const body = (
    <>
      {tile}
      <div className="as-row-body">
        <div className="as-row-top">
          <h3 className="as-card-t">{name}</h3>
          {status}
        </div>
        <p className="as-card-line">{tagline}</p>
        {facts ? <div className="as-card-facts">{facts}</div> : null}
        {worksWith}
        {href && more ? <MoreLabel className="as-card-more">{more}</MoreLabel> : null}
      </div>
    </>
  );
  if (href)
    return (
      // states: a HeroUI Link; the card's hover and focus ring are .as-card-link's (apps-store.css)
      <Link className="as-card as-row as-card-link" href={href}>
        {body}
      </Link>
    );
  return <article className="as-card as-row">{body}</article>;
}

/** Each rule icon of the category page's rules panel (ui.md: soft square, 18 px icon). */
const RULE_ICON: Record<AppsStoreRuleIcon, ComponentType<SVGProps<SVGSVGElement>>> = {
  shield: ShieldCheck,
  lock: Lock,
  log: Receipt,
  eye: Eye,
  key: Key,
};

/** One rule of the rules panel: its icon, a bold line and a muted line. */
export function StoreRule({
  icon,
  title,
  body,
}: {
  icon: AppsStoreRuleIcon;
  title: string;
  body: string;
}) {
  const I = RULE_ICON[icon];
  return (
    <div className="as-rule">
      <span aria-hidden="true" className="as-rule-ico">
        <I />
      </span>
      <span className="flex min-w-0 flex-col gap-1">
        <span className="as-rule-t">{title}</span>
        <span className="as-rule-p">{body}</span>
      </span>
    </div>
  );
}
