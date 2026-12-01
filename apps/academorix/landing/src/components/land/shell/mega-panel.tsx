import { cn } from "@heroui/styles";
import Image from "next/image";
import Link from "@/src/components/land/kit/page-link";

import { stripLocale, type Locale } from "@/src/functions/i18n/locale.function";
import type {
  NavBanner,
  NavFootLink,
  NavGroup,
  NavItem,
  NavMenu,
  NavModule,
  SiteSettingsDoc,
} from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";

import { AiMark } from "../brand/ai-mark";
import { Icon } from "../brand/icon";
import { Pictogram } from "../brand/pictogram";
import { More, MoreLabel, Picto, Status, type StatusKind } from "../kit/base";
import { FamilyGlyph } from "../kit/family";
import { hasLiveShot, LiveShot } from "../kit/live-shot";
import { OversightCard, OversightPictogram } from "../kit/oversight";
import { Photo } from "../kit/photo";
import { TitleLine } from "../kit/link";
import { SmartLink, isExternal } from "../util/smart-link";
import { BannerArt } from "./banner-art";

/** The newest changelog entry, for the "What's new" link of a menu's footer row. */
export interface LatestChange {
  title: string;
  /** Already formatted for the page's language. */
  date: string;
}

/** The chip of a menu link: its words decide the kind (the site copy's status words). */
export function statusKind(badge: string, status: SiteSettingsDoc["land"]["status"]): StatusKind {
  if (badge === status.coming) return "coming";
  if (badge === status.invitation) return "invitation";
  return "beta";
}

/** True for the AI item (drawn with the Academorix AI mark, never a pictogram). */
const isAi = (href: string) => /(^|\/)ai$/.test(href.split(/[?#]/)[0] ?? "");
/** True for Academorix Oversight (drawn with its own pictogram). */
const isOversight = (href: string) => /(^|\/)oversight$/.test(href.split(/[?#]/)[0] ?? "");

/**
 * One row of a menu, one anatomy for every menu (PAGE-TYPES section 12): a tile (a pictogram, a
 * drawn role avatar, a family glyph or the AI mark), the title, a one-line excerpt (13 px), at least
 * 52 px tall. Never a bare text link. In a mega panel (`panel`) every tile is the same neutral 40 px
 * tile with a `mark` pictogram, a named product (Pay, Studio, Sites, Shop) keeping its own glyph, not
 * a bigger tile, and only the current page's tile lime (ui.md "Mega-menu tiles", ACA-2939); there the
 * Oversight row is the panel's lifted surface, never Night.
 */
export function MenuLink({
  item,
  status,
  panel = false,
}: {
  item: NavItem;
  status: SiteSettingsDoc["land"]["status"];
  /** Drawn in a header mega panel (the desktop menus), not the phone menu. */
  panel?: boolean;
}) {
  const chip = item.badge ? (
    <Status kind={statusKind(item.badge, status)}>{item.badge}</Status>
  ) : null;
  const named = Boolean(item.product);
  const tile = isOversight(item.href) ? (
    <OversightPictogram size={24} />
  ) : item.product === "ai" || isAi(item.href) ? (
    <Picto className="lk-ai-tile lk-tile">
      <AiMark className="size-5 text-(--ai-ink)" />
    </Picto>
  ) : item.product && item.product !== "app" ? (
    <span aria-hidden="true" className="ld-picto lk-tile lk-ptile">
      <FamilyGlyph product={item.product} size={24} />
    </span>
  ) : item.avatar ? (
    <span aria-hidden="true" className="lk-avt">
      {/* The brand package's drawn role avatar (a file under public/brand/avatars). */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        alt=""
        decoding="async"
        height={36}
        src={`/brand/avatars/${item.avatar}.svg`}
        width={36}
      />
    </span>
  ) : item.icon ? (
    <span aria-hidden="true" className="ld-picto lk-tile">
      <Pictogram name={item.icon} size={18} />
    </span>
  ) : item.glyph ? (
    <Picto className="lk-tile" icon={item.glyph} size="sm" />
  ) : null;
  return (
    // states: styled by `.ld-mlink` in land.css (hover, pressed, focus, current)
    <SmartLink
      className={cn(
        "ld-mlink",
        named && "lk-named",
        !tile && "plain",
        isOversight(item.href) && "lk-ovs-row",
        isOversight(item.href) && !panel && "dark",
      )}
      href={item.href}
      icon={false}
      // the mark closes the title line (TitleLine), never a grid cell of its own under the tile
      mark={false}
    >
      {tile}
      <span className="min-w-0">
        <b>
          <TitleLine chip={chip} external={isExternal(item.href)}>
            {item.title}
          </TitleLine>
        </b>
        {item.description ? <small>{item.description}</small> : null}
      </span>
    </SmartLink>
  );
}

/** The fanned sport cards of the Sports menu's featured panel: pictograms, never a photograph. */
function SportFan({ items }: { items: NavItem[] }) {
  return (
    <span aria-hidden="true" className="lk-fan">
      {items.map((it, n) => (
        <span key={it.href} className="lk-fan-c" data-n={n}>
          {it.icon ? <Pictogram name={it.icon} size={28} /> : null}
          <i>{it.title}</i>
        </span>
      ))}
    </span>
  );
}

/**
 * The featured panel on the far side of the columns (PAGE-TYPES section 12): it fills the row.
 * A photo (with a play mark and its length when it stands for a clip: Studio), or the fanned
 * sport cards (`visual: "fan"`, the cards drawn from the menu's own items).
 */
export function FeatureCard({
  feature,
  locale,
  clipLength,
  className,
  items = [],
}: {
  feature: NavModule;
  locale: Locale;
  clipLength: string;
  className?: string;
  /** The menu's items, to resolve `feature.fan`. */
  items?: NavItem[];
}) {
  // The addresses of `fan` carry no locale prefix, the menu's items do: compare without it.
  const fan =
    feature.visual === "fan"
      ? (feature.fan ?? []).flatMap((href) => {
          const item = items.find((i) => stripLocale(i.href) === stripLocale(href));
          return item ? [item] : [];
        })
      : [];
  const clip = Boolean(feature.seconds);
  return (
    // states: styled by `.lk-mfeat` in land.css (hover, pressed, focus)
    <Link className={cn("lk-mfeat", className)} href={feature.link.href}>
      <span className={cn("lk-mfeat-pic", clip && "is-clip", fan.length > 0 && "is-fan")}>
        {fan.length ? (
          <SportFan items={fan} />
        ) : feature.photo ? (
          <Photo fill alt="" id={feature.photo} locale={locale} sizes="320px" />
        ) : null}
        {feature.seconds ? (
          <span className="lk-mfeat-len">{fill(clipLength, { seconds: feature.seconds })}</span>
        ) : null}
      </span>
      <span className="flex flex-wrap items-center gap-2 text-[16px] leading-snug font-semibold">
        {feature.title}
        {feature.badge ? <Status kind="module">{feature.badge}</Status> : null}
      </span>
      <span className="text-[13px] leading-snug text-muted">{feature.body}</span>
      <MoreLabel className="text-[14px]">{feature.link.label}</MoreLabel>
    </Link>
  );
}

/** The menu's own footer row: overview, what's new (with the newest entry), where data is kept. */
export function MenuFoot({ foot, latest }: { foot: NavFootLink[]; latest?: LatestChange }) {
  return (
    <ul className="lk-mfoot">
      {foot.map((f) => (
        <li key={f.href + f.label}>
          {/* states: styled by `.lk-mfoot a` in land.css (hover, pressed, focus) */}
          <SmartLink href={f.href} icon={false} mark={false}>
            {f.glyph ? <Icon className="lk-mfoot-ic" name={f.glyph} /> : null}
            <TitleLine external={isExternal(f.href)}>{f.label}</TitleLine>
            {f.latest === "changelog" && latest ? (
              <span className="lk-mfoot-note">
                {latest.title}, {latest.date}
              </span>
            ) : null}
          </SmartLink>
        </li>
      ))}
    </ul>
  );
}

/** The command centre's small sample wall in the Oversight band (LandNavMega B): drawn live once
 * built, its picture until then. Decorative: the band's words carry the meaning. */
const OVERSIGHT_WALL = "shell/oversight-wall";
function OversightWall() {
  return hasLiveShot(OVERSIGHT_WALL) ? (
    <LiveShot name={OVERSIGHT_WALL} />
  ) : (
    <Image alt="" height={109} src={`/shots/${OVERSIGHT_WALL}.webp`} width={341} />
  );
}

/** A banner: the Oversight band (second product), or a picture card (earlier menus). */
export function MenuBanner({
  banner,
  locale,
  settings,
  placement = "band",
}: {
  banner: NavBanner;
  locale: Locale;
  settings: SiteSettingsDoc;
  placement?: "band" | "row";
}) {
  if (banner.visual === "oversight") {
    return (
      <OversightCard
        action={banner.link.label}
        aside={placement === "band" ? <OversightWall /> : undefined}
        badge={banner.badge}
        body={banner.body}
        href={banner.link.href}
        label={settings.land.oversight.label}
        note={banner.note}
        placement={placement}
        title={placement === "row" ? banner.title : undefined}
        word={settings.land.oversight.word}
      />
    );
  }
  return (
    <Link
      className="group flex flex-col gap-2 rounded-(--radius-lg) hover:opacity-90 active:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-focus"
      href={banner.link.href}
    >
      <BannerArt banner={banner} locale={locale} />
      <span className="text-[14px] leading-snug font-semibold">{banner.title}</span>
      <MoreLabel className="text-[14px]">{banner.link.label}</MoreLabel>
    </Link>
  );
}

function GroupColumn({ group, settings }: { group: NavGroup; settings: SiteSettingsDoc }) {
  const cols = group.columns ?? 1;
  return (
    <div className="ld-mcol" style={{ gridColumn: `span ${cols}` }}>
      {group.title ? (
        <p className="ld-label lk-mlabel flex items-center gap-2">
          {group.icon ? <Pictogram className="text-mark" name={group.icon} size={16} /> : null}
          {group.title}
        </p>
      ) : null}
      <ul className={cn("lk-mlist", cols === 2 && "c2", cols === 3 && "c3")}>
        {group.items.map((item) => (
          <li key={item.href + item.title}>
            <MenuLink panel item={item} status={settings.land.status} />
          </li>
        ))}
      </ul>
      {group.link ? (
        <More className="mt-1 px-3 text-[14px]" href={group.link.href}>
          {group.link.label}
        </More>
      ) : null}
    </div>
  );
}

/**
 * Whether a panel shows its featured card: only when every title fits on one line at 1280 px
 * (ui.md "Mega-menu tiles", CTO 1 Dec 2026, ACA-2939). Beside four item columns the columns narrow
 * and titles wrap, so a panel of four or more columns drops it and its product keeps its normal tile
 * (today the Product panel: Studio stays in "Coaching and the app"). Pinned by
 * scripts/subnav-pill.test.mjs.
 */
export function featureFits(span: number): boolean {
  return span < 4;
}

/**
 * The panel of one header menu (PAGE-TYPES section 12; boards LandNavMega and its redraw): its
 * groups as columns 24 px apart, one featured panel on the right that fills the row, the menu's own
 * footer row, then the second-product band (Oversight) across the full width. Rendered on the
 * server and handed to the header (a client component) as a node.
 */
export function MegaPanel({
  menu,
  locale,
  settings,
  latest,
}: {
  menu: NavMenu;
  locale: Locale;
  settings: SiteSettingsDoc;
  latest?: LatestChange;
}) {
  const groups = (menu.groups ?? []).filter((g) => !g.below);
  const below = (menu.groups ?? []).filter((g) => g.below);
  const span = groups.reduce((n, g) => n + (g.columns ?? 1), 0);
  const bands = (menu.banners ?? []).filter((b) => b.visual === "oversight");
  const pictures = (menu.banners ?? []).filter((b) => b.visual !== "oversight");
  const feature = menu.feature && featureFits(span) ? menu.feature : undefined;
  const aside = feature || pictures.length;
  const items = (menu.groups ?? []).flatMap((g) => g.items);
  return (
    <div className="flex flex-col gap-5">
      <div
        className="lk-mgrid"
        style={{
          // The columns share the row with the featured panel, which stretches to the row's height.
          gridTemplateColumns: aside
            ? `repeat(${span}, minmax(0, 1fr)) minmax(0, ${span > 3 ? 0.9 : 1.15}fr)`
            : `repeat(${span}, minmax(0, 1fr))`,
        }}
      >
        {groups.map((g) => (
          <GroupColumn key={g.key} group={g} settings={settings} />
        ))}
        {aside ? (
          <div className="flex min-w-0 flex-col gap-4 self-stretch">
            {feature ? (
              <FeatureCard
                clipLength={settings.land.menu.clipLength}
                feature={feature}
                items={items}
                locale={locale}
              />
            ) : null}
            {pictures.map((b) => (
              <MenuBanner key={b.key} banner={b} locale={locale} settings={settings} />
            ))}
          </div>
        ) : null}
      </div>
      {below.map((g) => (
        <div key={g.key} className="lk-mbelow">
          <GroupColumn group={g} settings={settings} />
        </div>
      ))}
      {menu.foot?.length ? <MenuFoot foot={menu.foot} latest={latest} /> : null}
      {bands.map((b) => (
        <MenuBanner key={b.key} banner={b} locale={locale} settings={settings} />
      ))}
    </div>
  );
}
