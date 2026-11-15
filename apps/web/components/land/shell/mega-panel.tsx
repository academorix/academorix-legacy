import { cn } from "@heroui/styles";
import Image from "next/image";
import Link from "next/link";

import type { Locale } from "@/lib/i18n/locale";
import type {
  NavBanner,
  NavFootLink,
  NavGroup,
  NavItem,
  NavMenu,
  NavModule,
  SiteSettingsDoc,
} from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";

import { AiMark } from "../brand/ai-mark";
import { Icon } from "../brand/icon";
import { Pictogram } from "../brand/pictogram";
import { More, MoreLabel, Picto, Status, type StatusKind } from "../kit/base";
import { hasLiveShot, LiveShot } from "../kit/live-shot";
import { OversightCard, OversightPictogram } from "../kit/oversight";
import { Photo } from "../kit/photo";
import { SmartLink } from "../util/smart-link";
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

/** One row of a menu: icon tile, title, one line under it; or a plain link behind the slash. */
export function MenuLink({
  item,
  plain,
  status,
}: {
  item: NavItem;
  plain?: boolean;
  status: SiteSettingsDoc["land"]["status"];
}) {
  const chip = item.badge ? (
    <Status kind={statusKind(item.badge, status)}>{item.badge}</Status>
  ) : null;
  if (plain && !isOversight(item.href)) {
    return (
      // states: styled by `.ld-mlink` in land.css (hover, pressed, focus, current)
      <SmartLink className="ld-mlink plain lk-slash" href={item.href} icon={false}>
        <span className="min-w-0">
          <b className="flex flex-wrap items-center gap-2">
            {item.title}
            {chip}
          </b>
        </span>
      </SmartLink>
    );
  }
  const tile = isOversight(item.href) ? (
    <OversightPictogram size={24} />
  ) : isAi(item.href) ? (
    <Picto className="lk-ai-tile">
      <AiMark className="size-5 text-(--ai-ink)" />
    </Picto>
  ) : item.icon || item.glyph ? (
    <Picto icon={item.glyph} pictogram={item.icon} size="sm" />
  ) : null;
  return (
    // states: styled by `.ld-mlink` in land.css (hover, pressed, focus, current)
    <SmartLink
      className={cn("ld-mlink", !tile && "plain", isOversight(item.href) && "lk-ovs-row dark")}
      href={item.href}
      icon={false}
    >
      {tile}
      <span className="min-w-0">
        <b className="flex flex-wrap items-center gap-2">
          {item.title}
          {chip}
        </b>
        {item.description ? <small>{item.description}</small> : null}
      </span>
    </SmartLink>
  );
}

/** The feature card on the far side of the columns (Coach Studio): picture, words, one link. */
export function FeatureCard({
  feature,
  locale,
  clipLength,
  className,
}: {
  feature: NavModule;
  locale: Locale;
  clipLength: string;
  className?: string;
}) {
  return (
    // states: styled by `.lk-mfeat` in land.css (hover, pressed, focus)
    <Link className={cn("lk-mfeat", className)} href={feature.link.href}>
      <span className="lk-mfeat-pic">
        {feature.photo ? (
          <Photo fill alt="" id={feature.photo} locale={locale} sizes="240px" />
        ) : null}
        {feature.seconds ? (
          <span className="lk-mfeat-len">{fill(clipLength, { seconds: feature.seconds })}</span>
        ) : null}
      </span>
      <span className="flex flex-wrap items-center gap-2 text-[15px] font-semibold">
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
          <SmartLink href={f.href} icon={false}>
            {f.glyph ? <Icon className="lk-mfoot-ic" name={f.glyph} /> : null}
            <span>{f.label}</span>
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

function GroupColumn({
  group,
  plain,
  settings,
}: {
  group: NavGroup;
  plain?: boolean;
  settings: SiteSettingsDoc;
}) {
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
            <MenuLink item={item} plain={plain} status={settings.land.status} />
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
 * The panel of one header menu (board LandNavMega): its groups as columns, the feature card on the
 * far side, the menu's own footer row, then the second-product band (Oversight) across the full
 * width. Rendered on the server and handed to the header (a client component) as a node.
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
  const aside = menu.feature || pictures.length;
  return (
    <div className="flex flex-col gap-5">
      <div
        className="lk-mgrid"
        style={{
          // A menu without a far-side card keeps its columns at reading width (LandNavMega C):
          // the panel stays docked across the page, the links do not spread over it.
          gridTemplateColumns: aside
            ? `repeat(${span}, minmax(0, 1fr)) minmax(0, 1.05fr)`
            : `repeat(${span}, minmax(0, 300px))`,
        }}
      >
        {groups.map((g) => (
          <GroupColumn key={g.key} group={g} plain={menu.plain} settings={settings} />
        ))}
        {aside ? (
          <div className="flex min-w-0 flex-col gap-4">
            {menu.feature ? (
              <FeatureCard
                clipLength={settings.land.menu.clipLength}
                feature={menu.feature}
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
          <GroupColumn group={g} plain={menu.plain} settings={settings} />
        </div>
      ))}
      {menu.foot?.length ? <MenuFoot foot={menu.foot} latest={latest} /> : null}
      {bands.map((b) => (
        <MenuBanner key={b.key} banner={b} locale={locale} settings={settings} />
      ))}
    </div>
  );
}
